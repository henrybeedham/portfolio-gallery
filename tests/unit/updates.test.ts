/**
 * Updates for copies of the repository (updates.ts), against a fake GitHub: an in-memory git with
 * the handful of REST endpoints the module uses, hashing blobs the way git does so a tree written
 * from inline text matches one made from the same files upstream.
 */
import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
	applyUpdate,
	connect,
	deployedFrom,
	disconnect,
	imageCommit,
	updatesOffered,
	updateStatus,
	UPSTREAM
} from '#lib/server/updates.js';

type Files = Record<string, string | Buffer>;

interface Entry {
	mode: string;
	sha: string;
}

interface Commit {
	sha: string;
	message: string;
	tree: string;
	parents: string[];
	date: string;
}

interface Repo {
	refs: Map<string, string>;
	commits: Map<string, Commit>;
	/** Trees as flat maps of file paths. */
	trees: Map<string, Map<string, Entry>>;
	blobs: Map<string, Buffer>;
}

const hash = (data: string | Buffer) => crypto.createHash('sha1').update(data).digest('hex');
const blobSha = (bytes: Buffer) =>
	hash(Buffer.concat([Buffer.from(`blob ${bytes.length}\0`), bytes]));
const treeSha = (tree: Map<string, Entry>) =>
	hash(
		[...tree]
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([path, entry]) => `${entry.mode} ${path} ${entry.sha}`)
			.join('\n')
	);

class FakeGitHub {
	repos = new Map<string, Repo>();
	token = 'github_pat_valid_token_0000';
	/** Requests seen, as `METHOD path`. */
	log: string[] = [];
	clock = Date.parse('2026-12-01T12:00:00Z');

	repo(name: string): Repo {
		let repo = this.repos.get(name);
		if (!repo) {
			repo = { refs: new Map(), commits: new Map(), trees: new Map(), blobs: new Map() };
			this.repos.set(name, repo);
		}
		return repo;
	}

	writeBlob(repo: Repo, bytes: Buffer) {
		const sha = blobSha(bytes);
		repo.blobs.set(sha, bytes);
		return sha;
	}

	writeTree(repo: Repo, tree: Map<string, Entry>) {
		const sha = treeSha(tree);
		repo.trees.set(sha, tree);
		return sha;
	}

	/** Commits `files` (the whole tree) to `name`'s main branch. */
	commit(name: string, files: Files, message: string) {
		const repo = this.repo(name);
		const tree = new Map<string, Entry>();
		for (const [path, content] of Object.entries(files)) {
			const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content);
			tree.set(path, { mode: '100644', sha: this.writeBlob(repo, bytes) });
		}
		const parent = repo.refs.get('main');
		return this.addCommit(repo, this.writeTree(repo, tree), message, parent ? [parent] : []);
	}

	addCommit(repo: Repo, tree: string, message: string, parents: string[], ref = true) {
		this.clock += 60_000;
		const date = new Date(this.clock).toISOString().replace('.000', '');
		const sha = hash(`${tree}${message}${parents.join()}${date}`);
		repo.commits.set(sha, { sha, message, tree, parents, date });
		if (ref) repo.refs.set('main', sha);
		return sha;
	}

	/** A file listing as GitHub gives it, with entries for the folders. */
	listing(tree: Map<string, Entry>, recursive: boolean) {
		const entries: { path: string; mode: string; type: string; sha: string }[] = [];
		const folders = new Map<string, Map<string, Entry>>();
		for (const [path, entry] of tree) {
			const parts = path.split('/');
			for (let i = 1; i < parts.length; i++) {
				const folder = parts.slice(0, i).join('/');
				if (!folders.has(folder)) folders.set(folder, new Map());
				folders.get(folder)!.set(path, entry);
			}
			if (recursive || parts.length === 1) entries.push({ path, type: 'blob', ...entry });
		}
		for (const [folder, contents] of folders) {
			if (recursive || !folder.includes('/')) {
				entries.push({ path: folder, mode: '040000', type: 'tree', sha: treeSha(contents) });
			}
		}
		return { tree: entries, truncated: false };
	}

	history(repo: Repo, from: string) {
		const commits: Commit[] = [];
		for (let sha: string | undefined = from; sha; sha = repo.commits.get(sha)?.parents[0]) {
			commits.push(repo.commits.get(sha)!);
		}
		return commits;
	}

	listed = (commit: Commit) => ({
		sha: commit.sha,
		commit: {
			message: commit.message,
			committer: { date: commit.date },
			tree: { sha: commit.tree }
		}
	});

	fetch = async (input: string | URL, init: RequestInit = {}) => {
		const url = new URL(String(input));
		const method = init.method ?? 'GET';
		this.log.push(`${method} ${url.pathname}`);
		const auth = new Headers(init.headers).get('Authorization');
		// Comparing public commits needs no token; everything else here does.
		const isPublic = !auth && method === 'GET' && /\/compare\//.test(url.pathname);
		if (!isPublic && auth !== `Bearer ${this.token}`) {
			return Response.json({ message: 'Bad credentials' }, { status: 401 });
		}
		const match = /^\/repos\/([^/]+\/[^/]+)(\/.*)?$/.exec(url.pathname);
		const repo = match && this.repos.get(match[1]);
		if (!match || !repo) return Response.json({ message: 'Not Found' }, { status: 404 });
		const rest = match[2] ?? '';
		const body = init.body ? JSON.parse(String(init.body)) : null;
		let m: RegExpExecArray | null;

		if (!rest) return Response.json({ full_name: match[1] });
		if ((m = /^\/git\/ref\/heads\/(.+)$/.exec(rest))) {
			const sha = repo.refs.get(decodeURIComponent(m[1]));
			return sha
				? Response.json({ object: { sha } })
				: Response.json({ message: 'Not Found' }, { status: 404 });
		}
		if ((m = /^\/git\/refs\/heads\/(.+)$/.exec(rest)) && method === 'PATCH') {
			const branch = decodeURIComponent(m[1]);
			const current = repo.refs.get(branch)!;
			if (!repo.commits.get(body.sha)?.parents.includes(current)) {
				return Response.json({ message: 'Update is not a fast forward' }, { status: 422 });
			}
			repo.refs.set(branch, body.sha);
			return Response.json({ object: { sha: body.sha } });
		}
		if ((m = /^\/git\/commits\/(\w+)$/.exec(rest))) {
			const commit = repo.commits.get(m[1])!;
			return Response.json({
				sha: commit.sha,
				message: commit.message,
				tree: { sha: commit.tree },
				committer: { date: commit.date }
			});
		}
		if (rest === '/git/commits' && method === 'POST') {
			return Response.json({
				sha: this.addCommit(repo, body.tree, body.message, body.parents, false)
			});
		}
		if ((m = /^\/git\/trees\/(\w+)$/.exec(rest))) {
			const tree = repo.trees.get(m[1]);
			if (!tree) return Response.json({ message: 'Not Found' }, { status: 404 });
			return Response.json(this.listing(tree, url.searchParams.get('recursive') === '1'));
		}
		if (rest === '/git/trees' && method === 'POST') {
			const tree = new Map(repo.trees.get(body.base_tree));
			for (const entry of body.tree) {
				if (entry.sha === null) tree.delete(entry.path);
				else if (entry.content !== undefined) {
					tree.set(entry.path, {
						mode: entry.mode,
						sha: this.writeBlob(repo, Buffer.from(entry.content, 'utf8'))
					});
				} else {
					if (!repo.blobs.has(entry.sha)) {
						return Response.json({ message: 'Invalid tree info' }, { status: 422 });
					}
					tree.set(entry.path, { mode: entry.mode, sha: entry.sha });
				}
			}
			return Response.json({ sha: this.writeTree(repo, tree) });
		}
		if ((m = /^\/git\/blobs\/(\w+)$/.exec(rest))) {
			const bytes = repo.blobs.get(m[1])!;
			return Response.json({ content: bytes.toString('base64'), encoding: 'base64' });
		}
		if (rest === '/git/blobs' && method === 'POST') {
			return Response.json({ sha: this.writeBlob(repo, Buffer.from(body.content, 'base64')) });
		}
		if (rest === '/commits') {
			const until = Date.parse(url.searchParams.get('until')!);
			const commits = this.history(repo, repo.refs.get(url.searchParams.get('sha')!)!)
				.filter((commit) => Date.parse(commit.date) <= until)
				.slice(0, Number(url.searchParams.get('per_page')));
			return Response.json(commits.map(this.listed));
		}
		if ((m = /^\/compare\/(\w+)\.\.\.(\w+)$/.exec(rest))) {
			if (!repo.commits.has(m[1])) return Response.json({ message: 'Not Found' }, { status: 404 });
			const commits: Commit[] = [];
			for (const commit of this.history(repo, repo.refs.get(m[2]) ?? m[2])) {
				if (commit.sha === m[1]) break;
				commits.unshift(commit);
			}
			return Response.json({ commits: commits.map(this.listed), total_commits: commits.length });
		}
		return Response.json({ message: `Unhandled ${method} ${rest}` }, { status: 500 });
	};
}

const UP = `${UPSTREAM.owner}/${UPSTREAM.repo}`;
const COPY = 'someone/portfolio-gallery';
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);

const v1: Files = {
	'.github/workflows/ci.yml': 'name: CI\n',
	'README.md': '# Gallery\n',
	'package.json': '{ "name": "gallery" }\n',
	'src/app.ts': 'export const version = 1;\n',
	'src/old.ts': 'export {};\n'
};
const v2: Files = {
	...v1,
	'.github/workflows/ci.yml': 'name: CI 2\n',
	'src/app.ts': 'export const version = 2; // “typographic” ✓\n',
	'static/icon.png': png
};
delete v2['src/old.ts'];

/** What Vercel's Deploy button makes: one commit, the same files, without `.github`. */
function vercelCopy(github: FakeGitHub, files: Files) {
	const copied = Object.fromEntries(
		Object.entries(files).filter(([path]) => !path.startsWith('.github/'))
	);
	return github.commit(COPY, copied, 'Initial commit');
}

function deployFrom(repo: string, sha: string | null) {
	const [owner, slug] = repo.split('/');
	vi.stubEnv('VERCEL_GIT_PROVIDER', 'github');
	vi.stubEnv('VERCEL_ENV', 'production');
	vi.stubEnv('VERCEL_GIT_REPO_OWNER', owner);
	vi.stubEnv('VERCEL_GIT_REPO_SLUG', slug);
	vi.stubEnv('VERCEL_GIT_COMMIT_REF', 'main');
	vi.stubEnv('VERCEL_GIT_COMMIT_SHA', sha ?? '');
}

function filesOf(github: FakeGitHub, name: string) {
	const repo = github.repo(name);
	const tree = repo.trees.get(repo.commits.get(repo.refs.get('main')!)!.tree)!;
	return Object.fromEntries([...tree].map(([path, entry]) => [path, repo.blobs.get(entry.sha)!]));
}

let github: FakeGitHub;

beforeEach(() => {
	github = new FakeGitHub();
	vi.stubGlobal('fetch', github.fetch);
});

afterEach(async () => {
	await disconnect();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

describe('deployedFrom', () => {
	test('reads Vercel’s variables for production deployments from GitHub', () => {
		const env = {
			VERCEL_GIT_PROVIDER: 'github',
			VERCEL_ENV: 'production',
			VERCEL_GIT_REPO_OWNER: 'someone',
			VERCEL_GIT_REPO_SLUG: 'gallery',
			VERCEL_GIT_COMMIT_REF: 'main',
			VERCEL_GIT_COMMIT_SHA: 'abc'
		};
		expect(deployedFrom(env)).toEqual({
			owner: 'someone',
			repo: 'gallery',
			branch: 'main',
			sha: 'abc'
		});
		expect(deployedFrom({ ...env, VERCEL_ENV: 'preview' })).toBeNull();
		expect(deployedFrom({ ...env, VERCEL_GIT_PROVIDER: 'gitlab' })).toBeNull();
		expect(deployedFrom({})).toBeNull();
	});
});

describe('updateStatus', () => {
	test('is null away from a GitHub deployment', async () => {
		expect(await updateStatus()).toBeNull();
	});

	test('has nothing to do for the original repository', async () => {
		deployFrom(UP, 'abc');
		expect(await updateStatus()).toEqual({ state: 'upstream', repo: UP });
	});

	test('asks for a token, linking to a filled-in GitHub form', async () => {
		deployFrom(COPY, 'abc');
		const status = await updateStatus();
		expect(status?.state).toBe('disconnected');
		const url = new URL((status as { tokenUrl: string }).tokenUrl);
		expect(url.searchParams.get('contents')).toBe('write');
		expect(url.searchParams.get('target_name')).toBe('someone');
		expect(url.searchParams.get('expires_in')).toBe('none');
	});
});

describe('a published Docker image', () => {
	test('knows its commit only when the image was built with one, and never on Vercel', () => {
		expect(imageCommit({ GALLERY_COMMIT: 'ABC1234' })).toBe('abc1234');
		expect(imageCommit({ GALLERY_COMMIT: '' })).toBeNull();
		expect(imageCommit({ GALLERY_COMMIT: 'not a sha' })).toBeNull();
		expect(imageCommit({ GALLERY_COMMIT: 'abc1234', VERCEL: '1' })).toBeNull();
	});

	test('lists what’s been published since, without a token', async () => {
		const first = github.commit(UP, v1, 'First');
		github.commit(UP, v2, 'Second');
		const third = github.commit(UP, { ...v2, 'README.md': '# Gallery 3\n' }, 'Third');
		vi.stubEnv('GALLERY_COMMIT', first);
		expect(updatesOffered()).toBe(true);
		const status = await updateStatus(true);
		expect(status?.state).toBe('pull');
		if (status?.state !== 'pull') return;
		expect(status.latest.sha).toBe(third);
		expect(status.changes.map((change) => change.message)).toEqual(['Third', 'Second']);
		expect(
			github.log.every((line) => line.startsWith('GET /repos/') && line.includes('/compare/'))
		).toBe(true);

		vi.stubEnv('GALLERY_COMMIT', third);
		expect((await updateStatus(true))?.state).toBe('current');
	});

	test('says when its commit isn’t upstream', async () => {
		github.commit(UP, v1, 'First');
		vi.stubEnv('GALLERY_COMMIT', 'abcdef1');
		const status = await updateStatus(true);
		expect(status?.state).toBe('error');
	});

	test('isn’t offered for a build from a checkout', async () => {
		expect(updatesOffered()).toBe(false);
		expect(await updateStatus()).toBeNull();
	});
});

describe('connect', () => {
	test('refuses a token GitHub doesn’t accept, or that can’t see the copy', async () => {
		github.commit(COPY, { 'README.md': 'x' }, 'Initial commit');
		deployFrom(COPY, null);
		expect(await connect('github_pat_wrong_token_0000')).toMatch(/didn’t accept/);
		deployFrom('someone/elsewhere', null);
		expect(await connect(github.token)).toMatch(/can’t see someone\/elsewhere/);
		expect(await connect('not a token')).toMatch(/doesn’t look like/);
	});
});

describe('updating a copy made by the Deploy button', () => {
	test('finds what’s new, updates in one commit, then follows the deployment', async () => {
		const first = github.commit(UP, v1, 'First version');
		const copied = vercelCopy(github, v1);
		const second = github.commit(UP, v2, 'Second version');
		deployFrom(COPY, copied);
		expect(await connect(github.token)).toBeNull();

		const status = await updateStatus(true);
		expect(status).toMatchObject({
			state: 'available',
			repo: COPY,
			latest: { sha: second, message: 'Second version' },
			files: 3,
			more: 0
		});
		// It found the version the copy was made from, so it lists only what came after.
		expect(status?.state === 'available' && status.changes.map((change) => change.sha)).toEqual([
			second
		]);
		expect(first).not.toBe(second);

		const commit = await applyUpdate();
		const copy = github.repo(COPY);
		expect(copy.refs.get('main')).toBe(commit);
		expect(copy.commits.get(commit)).toMatchObject({ parents: [copied] });
		expect(copy.commits.get(commit)!.message).toContain(`Upstream: ${UP}@${second}`);

		// The copy now has upstream's files, `.github` aside, byte for byte.
		const { '.github/workflows/ci.yml': _, ...expected } = v2;
		const files = filesOf(github, COPY);
		expect(Object.keys(files).sort()).toEqual(Object.keys(expected).sort());
		for (const [path, content] of Object.entries(expected)) {
			expect(files[path].equals(Buffer.from(content))).toBe(true);
		}
		// Text went inline; only the binary file was uploaded on its own.
		expect(github.log.filter((line) => line === `POST /repos/${COPY}/git/blobs`)).toHaveLength(1);

		// Vercel is still serving the old commit, then the new one.
		expect((await updateStatus(true))?.state).toBe('deploying');
		deployFrom(COPY, commit);
		expect(await updateStatus(true)).toMatchObject({ state: 'current', version: { sha: second } });
	});

	test('lists changes since the last update', async () => {
		github.commit(UP, v1, 'First version');
		vercelCopy(github, v1);
		github.commit(UP, v2, 'Second version');
		deployFrom(COPY, null);
		await connect(github.token);
		await applyUpdate();

		const third = github.commit(UP, { ...v2, 'src/new.ts': 'new\n' }, 'Third version');
		const fourth = github.commit(UP, { ...v2, 'src/new.ts': 'newer\n' }, 'Fourth version');
		const status = await updateStatus(true);
		expect(status?.state === 'available' && status.changes.map((change) => change.sha)).toEqual([
			fourth,
			third
		]);
	});

	test('keeps the copy’s own .github, and replaces its other changes', async () => {
		github.commit(UP, v1, 'First version');
		github.commit(
			COPY,
			{ ...v1, '.github/workflows/mine.yml': 'mine\n', 'src/app.ts': 'edited\n', 'extra.txt': 'x' },
			'Initial commit'
		);
		github.commit(UP, v2, 'Second version');
		deployFrom(COPY, null);
		await connect(github.token);

		const status = await updateStatus(true);
		// Its version can't be found (it was edited), so only the latest is shown.
		expect(status).toMatchObject({ state: 'available', changes: [] });

		await applyUpdate();
		const files = filesOf(github, COPY);
		expect(String(files['.github/workflows/mine.yml'])).toBe('mine\n');
		expect(String(files['.github/workflows/ci.yml'])).toBe('name: CI\n');
		expect(String(files['src/app.ts'])).toBe(String(v2['src/app.ts']));
		expect(files['extra.txt']).toBeUndefined();
	});

	test('says when it’s already up to date, and when the copy moved meanwhile', async () => {
		github.commit(UP, v1, 'First version');
		const copied = vercelCopy(github, v1);
		deployFrom(COPY, copied);
		await connect(github.token);
		expect((await updateStatus(true))?.state).toBe('current');
		await expect(applyUpdate()).rejects.toThrow(/already up to date/);

		github.commit(UP, v2, 'Second version');
		const real = github.fetch;
		vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
			// Someone pushes to the copy just before the update lands.
			if (init?.method === 'PATCH') github.commit(COPY, { 'README.md': 'pushed' }, 'Pushed');
			return real(input, init);
		});
		await expect(applyUpdate()).rejects.toThrow(/changed while updating/);
	});

	test('explains a token that can’t write', async () => {
		github.commit(UP, v1, 'First version');
		vercelCopy(github, v1);
		github.commit(UP, v2, 'Second version');
		deployFrom(COPY, null);
		await connect(github.token);
		const real = github.fetch;
		vi.stubGlobal('fetch', async (input: string, init?: RequestInit) =>
			init?.method === 'POST'
				? Response.json(
						{ message: 'Resource not accessible by personal access token' },
						{ status: 403 }
					)
				: real(input, init)
		);
		await expect(applyUpdate()).rejects.toThrow(/Contents: Read and write/);
	});
});
