import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { recordView } from '#lib/server/analytics.js';
import { getAlbumById, listHomeAlbums, setAlbumPublic, updateAlbum } from '#lib/server/albums.js';
import { hashPassword } from '#lib/server/auth.js';
import {
	keptImage,
	openImages,
	purgeIfChanged,
	shareNotFound,
	shareWithVisitors,
	startPurging
} from '#lib/server/cdn.js';
import { run } from '#lib/server/db.js';
import { deletePhotos, photoItems } from '#lib/server/photos.js';
import { background } from '#lib/server/runtime.js';
import { blobStorage } from '#lib/server/storage/blob.js';
import { saveStorageConfig } from '#lib/server/storage/index.js';
import { albumInput, makeAlbum, uploadPhoto } from './helpers.js';

const deleted = vi.hoisted(() => vi.fn(async (_tags: string[]) => {}));
vi.mock('@vercel/functions', () => ({ dangerouslyDeleteByTag: deleted }));

/** A stand-in Blob store: what's asked of it, and tokens that differ each time, as real ones do. */
const blob = vi.hoisted(() => ({ issued: 0, reads: [] as { key: string; useCache?: boolean }[] }));
vi.mock('@vercel/blob', () => ({
	issueSignedToken: async () => ({
		delegationToken: `token-${++blob.issued}`,
		clientSigningToken: 'secret',
		validUntil: Date.now() + 7 * 24 * 60 * 60 * 1000 - 60_000
	}),
	presignUrl: async (
		token: { delegationToken: string },
		options: { pathname: string; validUntil: number }
	) => ({
		presignedUrl: `https://store.example/${options.pathname}?until=${options.validUntil}&by=${token.delegationToken}`
	}),
	get: async (key: string, options: { useCache?: boolean }) => {
		blob.reads.push({ key, useCache: options.useCache });
		if (key.includes('missing')) return null;
		return { statusCode: 200, stream: new Response('image').body };
	},
	del: async () => {}
}));

const signed = { key: 'a', v: 1, w: 1, h: 1, src: { thumb: 'https://store.example/a' } };
const open = { key: 'b', v: 1, w: 1, h: 1 };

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
	blob.reads.length = 0;
});

describe('shareWithVisitors', () => {
	test('lets Vercel’s CDN keep a visitor’s page, tagged for purging', () => {
		vi.stubEnv('VERCEL', '1');
		const e = event('/wedding');
		shareWithVisitors(e, { images: [open, null] });
		expect(e.headers['vercel-cdn-cache-control']).toBe(
			'public, max-age=3600, stale-while-revalidate=2592000'
		);
		expect(e.headers['vercel-cache-tag']).toBe('gallery-pages');
	});

	test('for less than signed image URLs last, when the page has any', () => {
		vi.stubEnv('VERCEL', '1');
		const e = event('/wedding');
		shareWithVisitors(e, { images: [open, signed] });
		expect(e.headers['vercel-cdn-cache-control']).toBe(
			'public, max-age=3600, stale-while-revalidate=14400'
		);
	});

	test('never for an admin, a preview or a reload, or away from Vercel', () => {
		vi.stubEnv('VERCEL', '1');
		for (const e of [
			event('/wedding', true),
			event('/wedding?preview=1'),
			event('/wedding/__data.json?x-sveltekit-invalidated=01')
		]) {
			shareWithVisitors(e, { images: [] });
			expect(e.headers).toEqual({});
		}
		vi.stubEnv('VERCEL', '');
		const server = event('/wedding');
		shareWithVisitors(server, { images: [] });
		expect(server.headers).toEqual({});
	});

	test('not past an album’s expiry', () => {
		vi.stubEnv('VERCEL', '1');
		const soon = event('/wedding');
		shareWithVisitors(soon, {
			expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
			images: []
		});
		expect(soon.headers['vercel-cdn-cache-control']).toMatch(/^public, max-age=1(79\d|800)$/);
		const gone = event('/wedding');
		shareWithVisitors(gone, {
			expiresAt: new Date(Date.now() + 30_000).toISOString(),
			images: []
		});
		expect(gone.headers).toEqual({});
	});
});

describe('shareNotFound', () => {
	function answer(path: string, route: string | null, { isAdmin = false, status = 404 } = {}) {
		const response = new Response(null, { status });
		shareNotFound(
			{
				locals: { isAdmin },
				url: new URL(`https://gallery.example${path}`),
				route: { id: route },
				request: new Request(`https://gallery.example${path}`)
			} as Parameters<typeof shareNotFound>[0],
			response
		);
		return response.headers.get('vercel-cdn-cache-control');
	}

	test('keeps 404s for addresses that can’t be a page', () => {
		vi.stubEnv('VERCEL', '1');
		expect(answer('/wp-login.php', '/[slug]')).toBe('public, max-age=86400');
		expect(answer('/wp-admin/install', null)).toBe('public, max-age=86400');
	});

	test('but not ones that may be a private album, nor an admin’s, nor other answers', () => {
		vi.stubEnv('VERCEL', '1');
		expect(answer('/private-album', '/[slug]')).toBeNull();
		expect(answer('/media/abc/thumb', '/media/[key]/[variant]')).toBeNull();
		expect(answer('/wp-login.php', '/[slug]', { isAdmin: true })).toBeNull();
		expect(answer('/wp-login.php', '/[slug]', { status: 500 })).toBeNull();
		vi.stubEnv('VERCEL', '');
		expect(answer('/wp-login.php', '/[slug]')).toBeNull();
	});
});

describe('purging', () => {
	const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
	const purge = async () => {
		purgeIfChanged();
		await settle();
		return deleted.mock.calls.flatMap(([tags]) => tags).sort();
	};

	beforeEach(async () => {
		// Whatever setting up the test changed.
		vi.stubEnv('VERCEL', '1');
		purgeIfChanged();
		await settle();
		startPurging();
		deleted.mockClear();
	});

	test('empties the pages once after a change', async () => {
		await makeAlbum();
		expect(await purge()).toEqual(['gallery-pages']);
		purgeIfChanged();
		await settle();
		expect(deleted).toHaveBeenCalledTimes(1);
	});

	test('leaves them alone for reads, counted visits and private records', async () => {
		const album = await makeAlbum();
		await purge();
		deleted.mockClear();
		await listHomeAlbums();
		await recordView(album, { ip: '203.0.113.9', userAgent: 'Mozilla/5.0', host: 'x.example' });
		await run("UPDATE invoices SET notes = 'x'");
		expect(await purge()).toEqual([]);
	});

	test('covers what background work changed after the response', async () => {
		const album = await makeAlbum();
		await purge();
		deleted.mockClear();
		background(run('UPDATE albums SET title = ? WHERE id = ?', 'Later', album.id));
		await settle();
		expect(deleted).toHaveBeenCalledWith(['gallery-pages']);
	});

	test('forgets an album’s images when who may see them changes, or they go', async () => {
		const album = await makeAlbum();
		const photo = await uploadPhoto(album.id);
		await purge();
		deleted.mockClear();
		const tag = `gallery-album-${album.id}`;
		const input = albumInput({ ...album, passwordHash: null });

		await updateAlbum(album.id, { ...input, title: 'Another title' });
		expect(await purge()).not.toContain(tag);

		for (const change of [
			() => updateAlbum(album.id, { ...input, passwordHash: 'scrypt$x' }),
			() => updateAlbum(album.id, { ...input, expiresAt: '2030-01-01T00:00:00.000Z' }),
			() => setAlbumPublic(album.id, false),
			() => deletePhotos(album.id, [photo.id])
		]) {
			deleted.mockClear();
			await change();
			expect(await purge()).toContain(tag);
		}
	});

	test('does nothing away from Vercel', async () => {
		vi.stubEnv('VERCEL', '');
		await makeAlbum();
		expect(await purge()).toEqual([]);
	});
});

describe('images in a Blob store', () => {
	const past = '2020-01-01T00:00:00.000Z';
	const everyone = { id: 5, isPublic: true, locked: false, expiresAt: null };

	beforeEach(async () => {
		await saveStorageConfig({ kind: 'blob', token: 'blob-token' });
		vi.stubEnv('VERCEL', '1');
	});
	afterEach(() => saveStorageConfig({ kind: 'local' }));

	test('are kept only when anyone may see them, and only on Vercel', () => {
		expect(openImages(everyone)).toBe(true);
		expect(openImages({ ...everyone, isPublic: false })).toBe(false);
		expect(openImages({ ...everyone, locked: true })).toBe(false);
		expect(openImages({ ...everyone, expiresAt: past })).toBe(false);
		vi.stubEnv('VERCEL', '');
		expect(openImages(everyone)).toBe(false);
	});

	test('go out for the CDN to keep, tagged with their album, read past Blob’s own cache', async () => {
		const response = await keptImage('photos/thumbs/a.webp', everyone);
		expect(await response!.text()).toBe('image');
		expect(response!.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
		expect(response!.headers.get('vercel-cdn-cache-control')).toBe('public, max-age=2592000');
		expect(response!.headers.get('vercel-cache-tag')).toBe('gallery-images,gallery-album-5');
		expect(blob.reads).toEqual([{ key: 'photos/thumbs/a.webp', useCache: false }]);
	});

	test('are not kept for a private album, past an expiry, or when they’re missing', async () => {
		expect(await keptImage('photos/thumbs/a.webp', { ...everyone, locked: true })).toBeNull();
		expect(blob.reads).toEqual([]);
		expect(await keptImage('photos/thumbs/missing.webp', everyone)).toBeNull();
		const soon = new Date(Date.now() + 600_000).toISOString();
		const response = await keptImage('photos/thumbs/a.webp', { ...everyone, expiresAt: soon });
		expect(response!.headers.get('vercel-cdn-cache-control')).toMatch(
			/^public, max-age=(59\d|600)$/
		);
		expect(response!.headers.get('cache-control')).toMatch(/^public, max-age=(59\d|600)$/);
	});

	test('have signed URLs on a page only when they’re private', async () => {
		await saveStorageConfig({ kind: 'local' });
		const shown = await makeAlbum();
		const hidden = await makeAlbum({ passwordHash: await hashPassword('secret') });
		const [a, b] = [await uploadPhoto(shown.id), await uploadPhoto(hidden.id)];
		await saveStorageConfig({ kind: 'blob', token: 'blob-token' });
		const [first, second] = await photoItems([a.id, b.id]);
		expect(first.src).toBeUndefined();
		expect(second.src?.thumb).toMatch(/^https:\/\/store\.example\//);
		expect((await getAlbumById(shown.id))?.isPublic).toBe(true);
	});

	test('share one signing token between instances', async () => {
		const issued = blob.issued;
		const options = { type: 'image/webp', cacheControl: '' };
		const config = { kind: 'blob', token: 'shared' } as const;
		const [one, two] = [blobStorage(config), blobStorage(config)];
		const url = await one.url('photos/thumbs/a.webp', options);
		expect(await two.url('photos/thumbs/a.webp', options)).toBe(url);
		expect(blob.issued).toBe(issued + 1);
	});
});
