/**
 * Error reporting. Every unexpected error, on the server (hooks.server.ts's handleError, failed
 * background work, unhandled rejections) or in a visitor's browser (hooks.client.ts, posted to
 * /site/errors), is kept in `error_reports`, one row per kind of error with a count, and listed
 * under Settings → Errors. A new kind, or one that comes back after being marked fixed, is sent
 * as a notification (Discord and push, like downloads). With SENTRY_DSN set, each one also goes
 * to Sentry, GlitchTip or Bugsink (sentry.ts).
 */
import crypto from 'node:crypto';
import { isLoadFailure } from '#lib/load-failures.js';
import { all, get, insert, run } from './db.js';
import { notify } from './discord.js';
import { rateLimit } from './ratelimit.js';
import { sendToSentry } from './sentry.js';
import { notificationOn } from './settings.js';

export type ErrorSource = 'server' | 'browser';

export interface ErrorReport {
	id: number;
	source: ErrorSource;
	name: string;
	message: string;
	stack: string;
	path: string;
	method: string;
	userAgent: string;
	count: number;
	firstSeen: string;
	lastSeen: string;
	resolvedAt: string | null;
}

export interface ErrorInput {
	source: ErrorSource;
	/** The thrown value; or give `name`, `message` and `stack` (errors from browsers). */
	error?: unknown;
	name?: string;
	message?: string;
	stack?: string;
	path?: string;
	method?: string;
	userAgent?: string;
	status?: number;
	/** The reference shown to whoever saw the error. */
	reference?: string;
	/** The site's address, for the notification's link. */
	origin?: string;
}

/**
 * Only this many kinds of error are kept from each source; the oldest fixed ones go first. Anyone
 * can send browser errors, so they have an allowance of their own and never push out the server's.
 */
const KEEP: Record<ErrorSource, number> = { server: 300, browser: 100 };
/** At most this many notifications an hour, however much goes wrong. */
const NOTIFY_PER_HOUR = 6;

const clip = (value: string | undefined, max: number) => (value ?? '').slice(0, max);

/** The parts of a thrown value worth keeping. */
export function describe(error: unknown): { name: string; message: string; stack: string } {
	if (error instanceof Error) {
		return { name: error.name || 'Error', message: error.message, stack: error.stack ?? '' };
	}
	if (typeof error === 'string') return { name: 'Error', message: error, stack: '' };
	try {
		return { name: 'Error', message: JSON.stringify(error) ?? String(error), stack: '' };
	} catch {
		return { name: 'Error', message: String(error), stack: '' };
	}
}

/**
 * What makes two errors the same kind: where they happened, the error's type, its message with
 * numbers and ids taken out, and the first line of its stack that isn't in a library.
 */
export function fingerprint(source: ErrorSource, name: string, message: string, stack: string) {
	const general = message
		.replace(/\b[0-9a-f]{8,}\b/gi, '#')
		.replace(/\d+/g, '#')
		.slice(0, 300);
	const frame =
		stack
			.split('\n')
			.slice(1)
			.find((line) => /\bat\b|@/.test(line) && !/node_modules|node:internal/.test(line))
			?.replace(/:\d+:\d+\)?$/, '')
			.replace(/\?[^\s:)]*/, '')
			.trim() ?? '';
	return crypto
		.createHash('sha256')
		.update([source, name, general, frame].join('\n'))
		.digest('hex')
		.slice(0, 32);
}

/**
 * Browser noise that isn't the site's fault: extensions, other sites' scripts, resize loops,
 * scripts that Instagram's and Facebook's in-app browsers add to every page (`iabjs://`) and
 * requests that got no answer (hooks.client.ts leaves those out, but older pages still send them).
 */
export function isNoise(message: string, stack: string) {
	// Where it was thrown, as an in-app browser's script may only have called the site's code.
	const thrownIn = /[\w-]+:\/\//.exec(stack)?.[0];
	return (
		thrownIn === 'iabjs://' ||
		/^Script error\.?$/.test(message) ||
		/ResizeObserver loop/.test(message) ||
		isLoadFailure(message) ||
		/(?:chrome|moz|safari(?:-web)?)-extension:\/\//.test(stack)
	);
}

let recording = 0;

/**
 * Keeps an error, notifies about new kinds and passes it on to SENTRY_DSN. Never throws: reporting
 * an error must not become another one.
 */
export async function recordError(input: ErrorInput): Promise<void> {
	// Guards against an error in here (a database that's down, say) reporting itself for ever.
	if (recording > 5) return;
	recording++;
	try {
		const described = input.error !== undefined ? describe(input.error) : null;
		const name = clip(described?.name ?? input.name ?? 'Error', 120);
		const message = clip(described?.message ?? input.message ?? '', 2000) || 'Unknown error';
		const stack = clip(described?.stack ?? input.stack ?? '', 8000);
		if (input.source === 'browser' && isNoise(message, stack)) return;
		const print = fingerprint(input.source, name, message, stack);

		void sendToSentry({
			source: input.source,
			name,
			message,
			stack,
			url: input.origin && input.path ? `${input.origin}${input.path}` : input.path,
			method: input.method,
			userAgent: input.userAgent,
			status: input.status,
			id: input.reference
		});

		const before = await get<{ id: number; resolved_at: string | null }>(
			'SELECT id, resolved_at FROM error_reports WHERE fingerprint = ?',
			print
		);
		const fields = [
			message,
			stack,
			clip(input.path, 500),
			clip(input.method, 10),
			clip(input.userAgent, 400)
		];
		if (before) {
			await run(
				`UPDATE error_reports SET message = ?, stack = ?, path = ?, method = ?, user_agent = ?,
					count = count + 1, last_seen = iso_now(), resolved_at = NULL
				 WHERE id = ?`,
				...fields,
				before.id
			);
		} else {
			await insert(
				`INSERT INTO error_reports (message, stack, path, method, user_agent, fingerprint, source, name)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
				...fields,
				print,
				input.source,
				name
			);
			await run(
				`DELETE FROM error_reports WHERE id IN (
					SELECT id FROM error_reports
					WHERE source = ?
					ORDER BY (resolved_at IS NULL) DESC, last_seen DESC
					OFFSET ${KEEP[input.source]}
				)`,
				input.source
			);
		}

		// New, or back after being marked fixed.
		const fresh = !before || before.resolved_at !== null;
		if (
			fresh &&
			notificationOn('error') &&
			(await rateLimit('error-notify', NOTIFY_PER_HOUR, 60 * 60 * 1000))
		) {
			notify('error', {
				title: before ? 'An error came back' : 'Something went wrong',
				description: `**${name}: ${message.slice(0, 200)}**\n${input.source === 'browser' ? 'In a browser' : 'On the server'}${input.path ? `, at ${input.path.slice(0, 200)}` : ''}`,
				url: input.origin ? `${input.origin}/admin/settings/errors` : undefined
			});
		}
	} catch (error) {
		console.error('[gallery] Couldn’t record an error:', error);
	} finally {
		recording--;
	}
}

interface Row {
	id: number;
	source: ErrorSource;
	name: string;
	message: string;
	stack: string;
	path: string;
	method: string;
	user_agent: string;
	count: number;
	first_seen: string;
	last_seen: string;
	resolved_at: string | null;
}

const toReport = (row: Row): ErrorReport => ({
	id: row.id,
	source: row.source,
	name: row.name,
	message: row.message,
	stack: row.stack,
	path: row.path,
	method: row.method,
	userAgent: row.user_agent,
	count: row.count,
	firstSeen: row.first_seen,
	lastSeen: row.last_seen,
	resolvedAt: row.resolved_at
});

const COLUMNS = `id, source, name, message, stack, path, method, user_agent, count, first_seen,
	last_seen, resolved_at`;

/** Every kind of error kept, most recent first. */
export async function listErrors(): Promise<ErrorReport[]> {
	return (await all<Row>(`SELECT ${COLUMNS} FROM error_reports ORDER BY last_seen DESC`)).map(
		toReport
	);
}

export async function getError(id: number): Promise<ErrorReport | undefined> {
	const row = await get<Row>(`SELECT ${COLUMNS} FROM error_reports WHERE id = ?`, id);
	return row && toReport(row);
}

/** Kinds of error not yet marked fixed, for the sidebar. */
export async function openErrorCount(): Promise<number> {
	return (
		(await get<{ n: number }>('SELECT COUNT(*) AS n FROM error_reports WHERE resolved_at IS NULL'))
			?.n ?? 0
	);
}

/** Marks one kind of error fixed (or, with `fixed` false, not). It reopens if it happens again. */
export async function resolveError(id: number, fixed = true) {
	await run(
		`UPDATE error_reports SET resolved_at = ${fixed ? 'iso_now()' : 'NULL'} WHERE id = ?`,
		id
	);
}

export async function resolveAllErrors() {
	await run('UPDATE error_reports SET resolved_at = iso_now() WHERE resolved_at IS NULL');
}

/** Forgets the errors marked fixed. */
export async function clearResolvedErrors() {
	await run('DELETE FROM error_reports WHERE resolved_at IS NOT NULL');
}
