import { afterEach, describe, expect, test, vi } from 'vitest';
import { purgeAfterChange, shareWithVisitors } from '#lib/server/cdn.js';

const deleted = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@vercel/functions', () => ({ dangerouslyDeleteByTag: deleted }));

function event(path: string, isAdmin = false) {
	const headers: Record<string, string> = {};
	return {
		headers,
		locals: { isAdmin },
		url: new URL(`https://gallery.example${path}`),
		setHeaders: (more: Record<string, string>) => Object.assign(headers, more)
	};
}

afterEach(() => {
	vi.unstubAllEnvs();
	deleted.mockClear();
});

describe('shareWithVisitors', () => {
	test('lets Vercel’s CDN keep a visitor’s page, tagged for purging', () => {
		vi.stubEnv('VERCEL', '1');
		const e = event('/wedding');
		shareWithVisitors(e);
		expect(e.headers['vercel-cdn-cache-control']).toBe(
			'public, max-age=3600, stale-while-revalidate=14400'
		);
		expect(e.headers['vercel-cache-tag']).toBe('gallery-pages');
	});

	test('never for an admin, a preview or a reload, or away from Vercel', () => {
		vi.stubEnv('VERCEL', '1');
		for (const e of [
			event('/wedding', true),
			event('/wedding?preview=1'),
			event('/wedding/__data.json?x-sveltekit-invalidated=01')
		]) {
			shareWithVisitors(e);
			expect(e.headers).toEqual({});
		}
		vi.stubEnv('VERCEL', '');
		const server = event('/wedding');
		shareWithVisitors(server);
		expect(server.headers).toEqual({});
	});

	test('not past an album’s expiry', () => {
		vi.stubEnv('VERCEL', '1');
		const soon = event('/wedding');
		shareWithVisitors(soon, new Date(Date.now() + 30 * 60_000).toISOString());
		expect(soon.headers['vercel-cdn-cache-control']).toMatch(/^public, max-age=1(79\d|800)$/);
		const gone = event('/wedding');
		shareWithVisitors(gone, new Date(Date.now() + 30_000).toISOString());
		expect(gone.headers).toEqual({});
	});
});

describe('purgeAfterChange', () => {
	const post = new Request('https://gallery.example/', { method: 'POST' });

	test('empties the CDN after a successful change from the admin side', async () => {
		vi.stubEnv('VERCEL', '1');
		purgeAfterChange(post, '/admin/api/albums/1', 200);
		purgeAfterChange(post, '/mcp', 200);
		await vi.waitFor(() => expect(deleted).toHaveBeenCalledTimes(2));
		expect(deleted).toHaveBeenCalledWith('gallery-pages');
	});

	test('not for reads, failures, visitors’ forms, or away from Vercel', async () => {
		vi.stubEnv('VERCEL', '1');
		purgeAfterChange(new Request('https://gallery.example/admin'), '/admin', 200);
		purgeAfterChange(post, '/admin/api/albums/1', 400);
		purgeAfterChange(post, '/wedding', 200);
		purgeAfterChange(post, '/administrator', 200);
		purgeAfterChange(post, '/admin/api/search', 200);
		vi.stubEnv('VERCEL', '');
		purgeAfterChange(post, '/admin/api/albums/1', 200);
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(deleted).not.toHaveBeenCalled();
	});
});
