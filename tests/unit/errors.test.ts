/** Error reporting: grouping, reopening, noise, and the Sentry envelope's pieces. */
import { describe, expect, test } from 'vitest';
import { run } from '#lib/server/db.js';
import {
	clearResolvedErrors,
	fingerprint,
	isNoise,
	listErrors,
	openErrorCount,
	recordError,
	resolveError
} from '#lib/server/errors.js';
import { parseDsn, stackFrames } from '#lib/server/sentry.js';
import { POST } from '../../src/routes/site/errors/+server.js';

describe('error reports', () => {
	test('the same kind of error is counted once, with numbers and ids ignored', async () => {
		const boom = (n: number) => {
			const error = new Error(`Photo ${n} not found`);
			error.stack = `Error: Photo ${n} not found\n    at load (/app/src/lib/server/photos.ts:10:5)`;
			return error;
		};
		await recordError({ source: 'server', error: boom(12), path: '/a' });
		await recordError({ source: 'server', error: boom(345), path: '/b' });
		const [report] = (await listErrors()).filter((r) => r.message.startsWith('Photo'));
		expect(report).toMatchObject({ count: 2, path: '/b', source: 'server', name: 'Error' });
		expect(await openErrorCount()).toBeGreaterThanOrEqual(1);

		await resolveError(report.id);
		expect((await listErrors()).find((r) => r.id === report.id)?.resolvedAt).toBeTruthy();
		// It comes back.
		await recordError({ source: 'server', error: boom(6), path: '/c' });
		const back = (await listErrors()).find((r) => r.id === report.id)!;
		expect(back).toMatchObject({ count: 3, resolvedAt: null });
	});

	test('browser errors keep their own kind, and noise is dropped', async () => {
		await recordError({
			source: 'browser',
			name: 'TypeError',
			message: 'x is undefined',
			stack: 'TypeError: x is undefined\n    at click (/_app/immutable/chunks/a.js:1:2)',
			path: '/wedding'
		});
		await recordError({ source: 'browser', message: 'Script error.' });
		await recordError({
			source: 'browser',
			message: 'boom',
			stack: 'Error: boom\n    at x (chrome-extension://abc/content.js:1:1)'
		});
		const browser = (await listErrors()).filter((r) => r.source === 'browser');
		expect(browser.map((r) => r.message)).toEqual(['x is undefined']);
		expect(isNoise('ResizeObserver loop completed with undelivered notifications.', '')).toBe(true);
	});

	test.each([
		'Failed to fetch dynamically imported module: https://example.com/_app/immutable/nodes/0.a.js',
		'Importing a module script failed.',
		'error loading dynamically imported module: https://example.com/_app/immutable/nodes/0.a.js',
		'Load failed',
		'Failed to fetch',
		'NetworkError when attempting to fetch resource.'
	])('a request that got no answer is noise: %s', (message) => {
		expect(isNoise(message, '')).toBe(true);
	});

	test('a page that couldn’t start is not noise', () => {
		const message = 'The page couldn’t start: Importing a module script failed.';
		expect(isNoise(message, '')).toBe(false);
	});

	test('an in-app browser’s own script is noise, but the site’s code under it isn’t', () => {
		const message = 'Error invoking postMessage: Java object is gone';
		const theirs = 'at sendDataToNative (iabjs://navigation_performance_logger_android:1:11722)';
		const ours = 'at click (https://example.com/_app/immutable/chunks/a.js:1:2)';
		expect(isNoise(message, `Error: ${message}\n    ${theirs}\n    ${ours}`)).toBe(true);
		expect(isNoise('boom', `Error: boom\n    ${ours}\n    ${theirs}`)).toBe(false);
	});

	test('clearing forgets only fixed errors', async () => {
		await recordError({ source: 'server', error: new Error('Keep me') });
		await recordError({ source: 'server', error: new Error('Forget me') });
		const forget = (await listErrors()).find((r) => r.message === 'Forget me')!;
		await resolveError(forget.id);
		await clearResolvedErrors();
		const left = (await listErrors()).map((r) => r.message);
		expect(left).toContain('Keep me');
		expect(left).not.toContain('Forget me');
	});

	test('fingerprints tell sources and places apart', () => {
		const a = fingerprint('server', 'Error', 'nope', 'Error\n    at a (/app/x.ts:1:1)');
		expect(fingerprint('server', 'Error', 'nope', 'Error\n    at a (/app/x.ts:9:9)')).toBe(a);
		expect(fingerprint('browser', 'Error', 'nope', 'Error\n    at a (/app/x.ts:1:1)')).not.toBe(a);
		expect(fingerprint('server', 'Error', 'nope', 'Error\n    at b (/app/y.ts:1:1)')).not.toBe(a);
	});
});

describe('how many are kept', () => {
	/** Fills the list with other kinds of error, last seen from `day` on. */
	const fill = (source: string, count: number, day: string) =>
		run(
			`INSERT INTO error_reports (fingerprint, source, message, last_seen)
			 SELECT ? || '-' || n, ?, ? || ' ' || n, ? || 'T' || lpad((n / 60)::text, 2, '0') || ':' || lpad((n % 60)::text, 2, '0') || ':00.000Z'
			 FROM generate_series(1, ?::int) AS n`,
			source,
			source,
			source,
			day,
			count
		);
	const kept = async (source: string) =>
		(await listErrors()).filter((report) => report.source === source);

	test('browser errors push out only each other, oldest first', async () => {
		await run('DELETE FROM error_reports');
		// The server's are all older than the browsers'.
		await fill('server', 300, '2020-01-01');
		await fill('browser', 100, '2021-01-01');
		await recordError({ source: 'browser', message: 'One more' });
		expect(await kept('server')).toHaveLength(300);
		const browser = (await kept('browser')).map((report) => report.message);
		expect(browser).toHaveLength(100);
		expect(browser).toContain('One more');
		expect(browser).toContain('browser 2');
		expect(browser).not.toContain('browser 1');
	});

	test('server errors keep the larger allowance, fixed ones going first', async () => {
		const fixed = (await kept('server')).find((report) => report.message === 'server 300')!;
		await resolveError(fixed.id);
		await recordError({ source: 'server', error: new Error('Another') });
		const server = (await kept('server')).map((report) => report.message);
		expect(server).toHaveLength(300);
		expect(server).toContain('Another');
		expect(server).toContain('server 1');
		expect(server).not.toContain('server 300');
		expect(await kept('browser')).toHaveLength(100);
	});
});

describe('reports from browsers', () => {
	const report = (address: string) =>
		POST({
			getClientAddress: () => address,
			url: new URL('https://photos.example.com/site/errors'),
			request: new Request('https://photos.example.com/site/errors', {
				method: 'POST',
				body: JSON.stringify({ message: 'It broke' })
			})
		} as Parameters<typeof POST>[0]);

	test('are limited for each address, and for everyone together', async () => {
		for (let i = 0; i < 20; i++) expect((await report('192.0.2.1')).status).toBe(204);
		expect((await report('192.0.2.1')).status).toBe(429);
		// 200 an hour altogether, wherever they come from.
		for (let i = 0; i < 180; i++) expect((await report(`198.51.100.${i}`)).status).toBe(204);
		expect((await report('203.0.113.1')).status).toBe(429);
	});
});

describe('Sentry', () => {
	test('reads a DSN', () => {
		expect(parseDsn('https://abc123@o1.ingest.sentry.io/4567')).toEqual({
			url: 'https://o1.ingest.sentry.io/api/4567/envelope/',
			key: 'abc123',
			dsn: 'https://abc123@o1.ingest.sentry.io/4567'
		});
		// Self-hosted, under a path (GlitchTip, Bugsink).
		expect(parseDsn('https://key@errors.example.com/sentry/2')?.url).toBe(
			'https://errors.example.com/sentry/api/2/envelope/'
		);
		expect(parseDsn('not a dsn')).toBeNull();
		expect(parseDsn('https://errors.example.com/2')).toBeNull();
		expect(parseDsn(undefined)).toBeNull();
	});

	test('reads stack frames, oldest call first', () => {
		const frames = stackFrames(
			'TypeError: nope\n    at inner (/app/a.js:3:7)\n    at /app/node_modules/x/b.js:9:1\nouter@https://site/c.js:1:2'
		);
		expect(frames.map((f) => f.function)).toEqual(['outer', '?', 'inner']);
		expect(frames[1]).toMatchObject({ filename: '/app/node_modules/x/b.js', in_app: false });
		expect(frames[2]).toMatchObject({ lineno: 3, colno: 7, in_app: true });
	});
});
