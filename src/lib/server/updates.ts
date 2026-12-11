/**
 * Updates: for Docker installs, whether a newer image has been published; for sites deployed from
 * a copy of the repository, bringing the copy up to date.
 *
 * A published image knows the commit it was built from (GALLERY_COMMIT, from docker.yml). GitHub's
 * public API says what's been added to `main` since, without a token; updating is pulling the new
 * image. Images built from a checkout don't know their commit, so they aren't checked.
 *
 * Vercel's Deploy button copies the repository into the user's GitHub account as a single new
 * commit, not a fork, so GitHub can't sync it and it shares no history with this one. This brings
 * the copy up to date through GitHub's API instead: it compares the copy's files with the latest
 * version here, and on request writes one commit that makes them the same. Vercel deploys the new
 * commit like any push.
 *
 * Only file contents are compared, so it works whatever the copy's history is. `.github/` is left
 * alone on both sides: Vercel leaves it out of the copy, and writing workflow files would need a
 * token with the Workflows permission too. Each update commit names the version it came from in an
 * `Upstream:` line, which is how later checks know what has changed since.
 *
 * It needs a fine-grained GitHub token with Contents: Read and write on the copy, pasted once under
 * Updates and kept in the `updates` settings row (a restore never replaces it, and backups leave it
 * out: data-export.ts).
 */
import { run } from './db.js';
import { put, read, remove, claim } from './ephemeral.js';
import { background } from './runtime.js';
import { configChanged, saveSetting, setting } from './snapshot.js';

/** Where updates come from. */
export const UPSTREAM = { owner: 'henrybeedham', repo: 'portfolio-gallery', branch: 'main' };
const UPSTREAM_NAME = `${UPSTREAM.owner}/${UPSTREAM.repo}`;

const API = 'https://api.github.com';
/** Paths never compared or written (see above). */
const SKIPPED = ['.github/'];
/** How long a check is trusted before GitHub is asked again. */
const CHECK_EVERY = 60 * 60 * 1000;
const STATUS_KEY = 'updates:status';
/** Text sent inline per request when writing the new tree, so no request gets too large. */
const TREE_BATCH_BYTES = 2_000_000;

/** The repository and branch this deployment was built from. */
export interface Source {
	owner: string;
	repo: string;
	branch: string;
	/** The commit the running deployment was built from. */
	sha: string | null;
}

/** A version of the app, as an upstream commit. */
export interface Version {
	sha: string;
	date: string;
	message: string;
	url: string;
}

export type UpdateStatus =
	/** Deployed from this repository itself: every push deploys, there's nothing to copy. */
	| { state: 'upstream'; repo: string }
	/** No token yet. */
	| { state: 'disconnected'; repo: string; tokenUrl: string }
	| { state: 'error'; repo: string; message: string; checkedAt: string }
	| { state: 'current'; repo: string; version: Version | null; checkedAt: string }
	/** The copy is up to date, but the running deployment is older: Vercel is building it. */
	| { state: 'deploying'; repo: string; version: Version | null; checkedAt: string }
	/** A Docker image older than the latest version: pulling the new image updates it. */
	| {
			state: 'pull';
			repo: string;
			latest: Version;
			/** Upstream commits since the image's, newest first. */
			changes: Version[];
			more: number;
			checkedAt: string;
	  }
	| {
			state: 'available';
			repo: string;
			latest: Version;
			/** Upstream commits since the copy's version, newest first (empty when that's unknown). */
			changes: Version[];
			/** How many more changes there are than are listed. */
			more: number;
			/** How many files the update changes. */
			files: number;
			checkedAt: string;
	  };

/**
 * The GitHub repository this deployment was built from: Vercel's system environment variables,
 * for production deployments only. Null anywhere else (Docker, `bun run dev`), where updating is
 * pulling a new image or code.
 */
export function deployedFrom(env: NodeJS.ProcessEnv = process.env): Source | null {
	if (env.VERCEL_GIT_PROVIDER !== 'github') return null;
	if (env.VERCEL_ENV && env.VERCEL_ENV !== 'production') return null;
	const owner = env.VERCEL_GIT_REPO_OWNER;
	const repo = env.VERCEL_GIT_REPO_SLUG;
	const branch = env.VERCEL_GIT_COMMIT_REF;
	if (!owner || !repo || !branch) return null;
	return { owner, repo, branch, sha: env.VERCEL_GIT_COMMIT_SHA || null };
}

/** The commit a published Docker image was built from, or null (a build from a checkout, Vercel). */
export function imageCommit(env: NodeJS.ProcessEnv = process.env): string | null {
	const sha = env.GALLERY_COMMIT?.trim().toLowerCase();
	return !env.VERCEL && sha && /^[0-9a-f]{7,40}$/.test(sha) ? sha : null;
}

function isUpstream(source: Source) {
	return (
		source.owner.toLowerCase() === UPSTREAM.owner.toLowerCase() &&
		source.repo.toLowerCase() === UPSTREAM.repo.toLowerCase()
	);
}

/** A link to GitHub's form for a fine-grained token, filled in with what updating needs. */
export function tokenUrl(source: Source) {
	const params = new URLSearchParams({
		name: 'Gallery updates',
		description: `Lets the gallery at ${source.owner}/${source.repo} update itself from ${UPSTREAM_NAME}.`,
		target_name: source.owner,
		expires_in: 'none',
		contents: 'write'
	});
	return `https://github.com/settings/personal-access-tokens/new?${params}`;
}

function savedToken(): string | null {
	const raw = setting('updates');
	if (!raw) return null;
	try {
		const token = JSON.parse(raw)?.token;
		return typeof token === 'string' && token ? token : null;
	} catch {
		return null;
	}
}

export class UpdateError extends Error {}

class GitHubError extends Error {
	constructor(
		readonly status: number,
		message: string
	) {
		super(message);
	}
}

/** A GitHub API request, with the token, or without one for public data (60 an hour). */
async function github<T>(token: string | null, path: string, init: RequestInit = {}): Promise<T> {
	const response = await fetch(path.startsWith('https:') ? path : API + path, {
		...init,
		headers: {
			Accept: 'application/vnd.github+json',
			...(token ? { Authorization: `Bearer ${token}` } : {}),
			'X-GitHub-Api-Version': '2022-11-28',
			'User-Agent': 'portfolio-gallery',
			...(init.body ? { 'Content-Type': 'application/json' } : {})
		},
		signal: AbortSignal.timeout(30_000)
	});
	if (!response.ok) {
		const body = await response.json().catch(() => null);
		throw new GitHubError(response.status, body?.message ?? response.statusText);
	}
	return response.json() as Promise<T>;
}

const post = <T>(token: string, path: string, body: unknown, method = 'POST') =>
	github<T>(token, path, { method, body: JSON.stringify(body) });

/** A readable reason for a failed GitHub request. */
function explain(error: unknown, source: Source): string {
	if (!(error instanceof GitHubError)) {
		return error instanceof Error ? error.message : String(error);
	}
	const repo = `${source.owner}/${source.repo}`;
	if (error.status === 401) return 'GitHub didn’t accept the token. It may have expired.';
	if (error.status === 404)
		return `The token can’t see ${repo}. Give it access to that repository.`;
	if (error.status === 403 && /rate limit/i.test(error.message)) {
		return 'GitHub’s rate limit was reached. Try again in an hour.';
	}
	if (error.status === 403) {
		return `The token can’t write to ${repo}. Give it Contents: Read and write.`;
	}
	return `GitHub said: ${error.message}`;
}

interface TreeEntry {
	path: string;
	mode: string;
	type: 'blob' | 'tree' | 'commit';
	sha: string;
}

interface GitCommit {
	sha: string;
	message: string;
	tree: { sha: string };
	committer: { date: string };
}

interface Head {
	commit: GitCommit;
	/** Files by path, without SKIPPED ones. */
	files: Map<string, TreeEntry>;
}

const skipped = (path: string) => SKIPPED.some((prefix) => path.startsWith(prefix));

async function head(token: string, owner: string, repo: string, branch: string): Promise<Head> {
	const ref = await github<{ object: { sha: string } }>(
		token,
		`/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`
	);
	const commit = await github<GitCommit>(
		token,
		`/repos/${owner}/${repo}/git/commits/${ref.object.sha}`
	);
	return { commit, files: await files(token, owner, repo, commit.tree.sha) };
}

async function files(token: string, owner: string, repo: string, tree: string) {
	const listing = await github<{ tree: TreeEntry[]; truncated: boolean }>(
		token,
		`/repos/${owner}/${repo}/git/trees/${tree}?recursive=1`
	);
	if (listing.truncated) throw new UpdateError('The repository is too large to compare.');
	return new Map(
		listing.tree
			.filter((entry) => entry.type !== 'tree' && !skipped(entry.path))
			.map((entry) => [entry.path, entry])
	);
}

/** What has to change for `copy` to match `latest`. */
export function difference(copy: Map<string, TreeEntry>, latest: Map<string, TreeEntry>) {
	const changed: TreeEntry[] = [];
	const removed: TreeEntry[] = [];
	for (const entry of latest.values()) {
		const mine = copy.get(entry.path);
		if (!mine || mine.sha !== entry.sha || mine.mode !== entry.mode) changed.push(entry);
	}
	for (const entry of copy.values()) if (!latest.has(entry.path)) removed.push(entry);
	return { changed, removed };
}

const UPSTREAM_LINE = /^Upstream: ([\w.-]+\/[\w.-]+)@([0-9a-f]{40})\s*$/m;

function version(commit: { sha: string; message: string; date: string }): Version {
	return {
		sha: commit.sha,
		date: commit.date,
		message: commit.message.split('\n')[0],
		url: `https://github.com/${UPSTREAM_NAME}/commit/${commit.sha}`
	};
}

interface ListedCommit {
	sha: string;
	commit: { message: string; committer: { date: string }; tree: { sha: string } };
}

const listed = (item: ListedCommit) =>
	version({ sha: item.sha, message: item.commit.message, date: item.commit.committer.date });

/**
 * The upstream commit the copy matches, if it can be found: the one its last update named, or for
 * a copy that has never been updated (made by the Deploy button), the upstream commit from just
 * before it with the same top-level folders and files.
 */
async function baseOf(token: string, source: Source, copy: GitCommit): Promise<string | null> {
	const named = UPSTREAM_LINE.exec(copy.message);
	if (named && named[1].toLowerCase() === UPSTREAM_NAME.toLowerCase()) return named[2];
	const { owner, repo, branch } = UPSTREAM;
	const until = new Date(Date.parse(copy.committer.date) + 60_000).toISOString();
	const candidates = await github<ListedCommit[]>(
		token,
		`/repos/${owner}/${repo}/commits?sha=${branch}&until=${until}&per_page=10`
	);
	const root = async (o: string, r: string, tree: string) => {
		const listing = await github<{ tree: TreeEntry[] }>(
			token,
			`/repos/${o}/${r}/git/trees/${tree}`
		);
		return listing.tree
			.filter((entry) => !skipped(entry.type === 'tree' ? `${entry.path}/` : entry.path))
			.map((entry) => `${entry.mode} ${entry.path} ${entry.sha}`)
			.sort()
			.join('\n');
	};
	const mine = await root(source.owner, source.repo, copy.tree.sha);
	for (const candidate of candidates) {
		if ((await root(owner, repo, candidate.commit.tree.sha)) === mine) return candidate.sha;
	}
	return null;
}

/** Compares the copy with the latest version and works out what an update would bring. */
async function compute(source: Source, token: string): Promise<UpdateStatus> {
	const repo = `${source.owner}/${source.repo}`;
	const checkedAt = new Date().toISOString();
	try {
		const [copy, latest] = await Promise.all([
			head(token, source.owner, source.repo, source.branch),
			head(token, UPSTREAM.owner, UPSTREAM.repo, UPSTREAM.branch)
		]);
		const latestVersion = version({
			sha: latest.commit.sha,
			message: latest.commit.message,
			date: latest.commit.committer.date
		});
		const { changed, removed } = difference(copy.files, latest.files);
		if (!changed.length && !removed.length) {
			// Vercel deploys the copy's newest commit; until it has, this is the older one.
			const building = source.sha !== null && source.sha !== copy.commit.sha;
			return { state: building ? 'deploying' : 'current', repo, version: latestVersion, checkedAt };
		}
		const base = await baseOf(token, source, copy.commit).catch(() => null);
		let changes: Version[] = [];
		let more = 0;
		if (base && base !== latest.commit.sha) {
			const comparison = await github<{ commits: ListedCommit[]; total_commits: number }>(
				token,
				`/repos/${UPSTREAM.owner}/${UPSTREAM.repo}/compare/${base}...${latest.commit.sha}`
			).catch(() => null);
			if (comparison) {
				changes = comparison.commits.map(listed).reverse().slice(0, 30);
				more = comparison.total_commits - changes.length;
			}
		}
		return {
			state: 'available',
			repo,
			latest: latestVersion,
			changes,
			more,
			files: changed.length + removed.length,
			checkedAt
		};
	} catch (error) {
		return { state: 'error', repo, message: explain(error, source), checkedAt };
	}
}

/** What's been published since the image's commit. */
async function computeImage(commit: string): Promise<UpdateStatus> {
	const checkedAt = new Date().toISOString();
	const { owner, repo, branch } = UPSTREAM;
	try {
		const comparison = await github<{ commits: ListedCommit[]; total_commits: number }>(
			null,
			`/repos/${owner}/${repo}/compare/${commit}...${branch}`
		);
		const changes = comparison.commits.map(listed).reverse();
		if (!changes.length) return { state: 'current', repo: UPSTREAM_NAME, version: null, checkedAt };
		return {
			state: 'pull',
			repo: UPSTREAM_NAME,
			latest: changes[0],
			changes: changes.slice(0, 30),
			more: comparison.total_commits - Math.min(30, changes.length),
			checkedAt
		};
	} catch (error) {
		const message =
			error instanceof GitHubError && error.status === 404
				? `This version (${commit.slice(0, 7)}) isn’t in ${UPSTREAM_NAME}, so it can’t be compared.`
				: error instanceof GitHubError && error.status === 403
					? 'GitHub’s rate limit was reached. Try again in an hour.'
					: error instanceof Error
						? error.message
						: String(error);
		return { state: 'error', repo: UPSTREAM_NAME, message, checkedAt };
	}
}

/** Keeps a check for a while (in `ephemeral`, so every instance shares it). */
async function remembered(
	fresh: boolean,
	compute: () => Promise<UpdateStatus>
): Promise<UpdateStatus> {
	if (!fresh) {
		const cached = await read(STATUS_KEY);
		if (cached) return JSON.parse(cached) as UpdateStatus;
	}
	const status = await compute();
	// Look again soon while Vercel builds (so the page notices when it's live) or after a problem.
	const ttl =
		status.state === 'deploying' ? 20_000 : status.state === 'error' ? 5 * 60_000 : CHECK_EVERY;
	await put(STATUS_KEY, JSON.stringify(status), ttl);
	return status;
}

/**
 * Whether there's an update. A check is kept for an hour; `fresh` asks GitHub again. Null when
 * this is neither a published image nor deployed from a GitHub repository.
 */
export async function updateStatus(fresh = false): Promise<UpdateStatus | null> {
	const source = deployedFrom();
	if (!source) {
		const commit = imageCommit();
		return commit ? remembered(fresh, () => computeImage(commit)) : null;
	}
	const repo = `${source.owner}/${source.repo}`;
	if (isUpstream(source)) return { state: 'upstream', repo };
	const token = savedToken();
	if (!token) return { state: 'disconnected', repo, tokenUrl: tokenUrl(source) };
	return remembered(fresh, () => compute(source, token));
}

/** Whether this site has an Updates page: a published image, or a copy of the repository. */
export function updatesOffered(): boolean {
	const source = deployedFrom();
	return source ? !isUpstream(source) : imageCommit() !== null;
}

/**
 * For the admin sidebar: the last check, without waiting for GitHub. When there's none, one is
 * started in the background for the next page.
 */
export async function lastUpdateStatus(): Promise<UpdateStatus | null> {
	const source = deployedFrom();
	if (!source && !imageCommit()) return null;
	if (source && (isUpstream(source) || !savedToken())) return updateStatus();
	const cached = await read(STATUS_KEY);
	if (cached) return JSON.parse(cached) as UpdateStatus;
	if (await claim('updates:checking', 60_000)) background(updateStatus(true));
	return null;
}

/** Saves a token after checking it can see the copy. Returns a problem, or null. */
export async function connect(token: string): Promise<string | null> {
	const source = deployedFrom();
	if (!source) return 'This site isn’t deployed from a GitHub repository.';
	token = token.trim();
	if (!/^[\w-]{20,255}$/.test(token)) return 'That doesn’t look like a GitHub token.';
	try {
		await github(token, `/repos/${source.owner}/${source.repo}`);
	} catch (error) {
		return explain(error, source);
	}
	await saveSetting('updates', JSON.stringify({ token }));
	await remove(STATUS_KEY);
	return null;
}

export async function disconnect() {
	await run(`DELETE FROM settings WHERE key = 'updates'`);
	await configChanged();
	await remove(STATUS_KEY);
}

/** Runs `fn` over `items`, a few at a time. */
async function inTurn<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
	const results: R[] = new Array(items.length);
	let next = 0;
	const worker = async () => {
		while (next < items.length) {
			const index = next++;
			results[index] = await fn(items[index]);
		}
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
	return results;
}

const utf8 = new TextDecoder('utf-8', { fatal: true });

/** The file as text, if it is text (GitHub writes inline content as UTF-8). */
function asText(bytes: Buffer): string | null {
	if (bytes.includes(0)) return null;
	try {
		return utf8.decode(bytes);
	} catch {
		return null;
	}
}

type NewEntry = Pick<TreeEntry, 'path' | 'mode' | 'type'> & {
	sha?: string | null;
	content?: string;
};

/**
 * Makes the copy match the latest version with one commit on its branch, which Vercel then
 * deploys. Files the copy has changed are replaced and files it added are removed (outside
 * `.github/`). Returns the new commit.
 */
export async function applyUpdate(): Promise<string> {
	const source = deployedFrom();
	const token = savedToken();
	if (!source || isUpstream(source) || !token) throw new UpdateError('Updates aren’t set up.');
	const { owner, repo } = source;
	try {
		const [copy, latest] = await Promise.all([
			head(token, owner, repo, source.branch),
			head(token, UPSTREAM.owner, UPSTREAM.repo, UPSTREAM.branch)
		]);
		const { changed, removed } = difference(copy.files, latest.files);
		if (!changed.length && !removed.length) throw new UpdateError('It’s already up to date.');

		// Files the copy doesn't have yet are read from upstream. Text goes inline in the new tree;
		// anything else is uploaded as a blob first.
		const known = new Set([...copy.files.values()].map((entry) => entry.sha));
		const entries: NewEntry[] = removed.map((entry) => ({
			path: entry.path,
			mode: entry.mode,
			type: entry.type,
			sha: null
		}));
		const added = await inTurn(changed, 8, async (entry): Promise<NewEntry> => {
			const base = { path: entry.path, mode: entry.mode, type: entry.type };
			if (entry.type !== 'blob' || known.has(entry.sha)) return { ...base, sha: entry.sha };
			const blob = await github<{ content: string; encoding: string }>(
				token,
				`/repos/${UPSTREAM.owner}/${UPSTREAM.repo}/git/blobs/${entry.sha}`
			);
			const bytes = Buffer.from(blob.content, blob.encoding === 'base64' ? 'base64' : 'utf8');
			const text = asText(bytes);
			if (text !== null) return { ...base, content: text };
			const created = await post<{ sha: string }>(token, `/repos/${owner}/${repo}/git/blobs`, {
				content: bytes.toString('base64'),
				encoding: 'base64'
			});
			return { ...base, sha: created.sha };
		});
		entries.push(...added);

		let tree = copy.commit.tree.sha;
		let batch: NewEntry[] = [];
		let size = 0;
		const flush = async () => {
			if (!batch.length) return;
			const made = await post<{ sha: string }>(token, `/repos/${owner}/${repo}/git/trees`, {
				base_tree: tree,
				tree: batch
			});
			tree = made.sha;
			batch = [];
			size = 0;
		};
		for (const entry of entries) {
			const bytes = entry.content?.length ?? 0;
			if (batch.length && size + bytes > TREE_BATCH_BYTES) await flush();
			batch.push(entry);
			size += bytes;
		}
		await flush();

		// Nothing is committed unless the result matches exactly.
		const result = await files(token, owner, repo, tree);
		const left = difference(result, latest.files);
		if (left.changed.length || left.removed.length) {
			throw new UpdateError(
				`The update didn’t come out the same as the latest version (${left.changed[0]?.path ?? left.removed[0]?.path}). Nothing was changed.`
			);
		}

		const title = latest.commit.message.split('\n')[0];
		const commit = await post<{ sha: string }>(token, `/repos/${owner}/${repo}/git/commits`, {
			message: `Update to ${title}\n\nUpstream: ${UPSTREAM_NAME}@${latest.commit.sha}\n`,
			tree,
			parents: [copy.commit.sha]
		});
		try {
			await post(
				token,
				`/repos/${owner}/${repo}/git/refs/heads/${encodeURIComponent(source.branch)}`,
				{ sha: commit.sha, force: false },
				'PATCH'
			);
		} catch (error) {
			if (error instanceof GitHubError && error.status === 422) {
				throw new UpdateError('The repository changed while updating. Try again.');
			}
			throw error;
		}
		await remove(STATUS_KEY);
		return commit.sha;
	} catch (error) {
		if (error instanceof UpdateError) throw error;
		throw new UpdateError(explain(error, source));
	}
}
