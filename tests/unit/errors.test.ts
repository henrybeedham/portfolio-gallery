/** Error reporting: grouping, reopening, noise, and the Sentry envelope's pieces. */
import { describe, expect, test } from 'vitest';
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
