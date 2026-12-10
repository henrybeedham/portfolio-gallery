import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { parseAlbumForm } from '#lib/server/album-form.js';
import {
	effectiveCoverId,
	getAlbumById,
	isIndexable,
	listHomeAlbums,
	listIndexableAlbums,
	setAlbumImage,
	validateSlug
} from '#lib/server/albums.js';
import { verifyPassword, hashPassword } from '#lib/server/auth.js';
import { getBooking, linkAlbum } from '#lib/server/bookings.js';
import { updateSettings } from '#lib/server/settings.js';
import { slugify } from '#lib/utils.js';
import { insertPhotoRow, makeAlbum, makeBooking } from './helpers.js';

const past = () => new Date(Date.now() - 864e5).toISOString();

describe('slugs', () => {
	test('must be lowercase words joined by single hyphens', async () => {
		expect(await validateSlug('summer-ball-2026')).toBeNull();
		expect(await validateSlug('')).toMatch(/required/);
		for (const bad of ['Summer', 'a--b', '-a', 'a-', 'a b', 'a_b', 'a/b', '..', 'a.b']) {
			expect(await validateSlug(bad), bad).toMatch(/lowercase/);
		}
	});

	test('can’t clash with another album, but an album keeps its own', async () => {
		const album = await makeAlbum({ slug: 'taken' });
		expect(await validateSlug('taken')).toMatch(/already uses/);
		expect(await validateSlug('taken', album.id)).toBeNull();
	});

	/**
	 * Albums live at the root, so every top-level route must be reserved (or be impossible as a slug)
	 * or an album could hide it.
	 */
	test('every top-level route is reserved', async () => {
		const routes = fs
			.readdirSync(path.resolve('src/routes'), { withFileTypes: true })
			.filter((entry) => entry.isDirectory() && !/^[[(]/.test(entry.name))
			.map((entry) => entry.name);
		expect(routes.length).toBeGreaterThan(5);
		for (const route of routes) {
			expect(await validateSlug(route), `/${route} must be in RESERVED_SLUGS`).not.toBeNull();
			// The album form slugifies first, which mustn't turn a route into something allowed either.
			const slug = slugify(route);
			if (slug === route) expect(await validateSlug(slug), route).toMatch(/reserved/);
		}
		for (const name of ['admin', 'api', 'media', 'site', '_app', 'healthz', 'mcp', 'oauth']) {
			expect(await validateSlug(name), name).not.toBeNull();
		}
	});
});

describe('homepage and search engines', () => {
	test('only public, current albums marked for the homepage are listed', async () => {
		const listed = await makeAlbum({ showOnHome: true, title: 'Listed' });
		const notListed = await makeAlbum({ showOnHome: false });
		const privateOne = await makeAlbum({ showOnHome: true, isPublic: false });
		const expired = await makeAlbum({ showOnHome: true, expiresAt: past() });
		const ids = (await listHomeAlbums()).map((card) => card.id);
		expect(ids).toContain(listed.id);
		expect(ids).not.toContain(notListed.id);
		expect(ids).not.toContain(privateOne.id);
		expect(ids).not.toContain(expired.id);
	});

	test('a locked album is listed without its photo count', async () => {
		const locked = await makeAlbum({ showOnHome: true, passwordHash: hashPassword('secret12') });
		await insertPhotoRow(locked.id);
		const card = (await listHomeAlbums()).find((c) => c.id === locked.id)!;
		expect(card.locked).toBe(true);
		expect(card.count).toBeNull();
	});

	test('the featured album is shown above the list, not in it, and is indexable', async () => {
		const featured = await makeAlbum({ showOnHome: true });
		await updateSettings({ featuredAlbumId: featured.id });
		expect((await listHomeAlbums()).map((c) => c.id)).not.toContain(featured.id);
		const linkOnly = await makeAlbum({ showOnHome: false });
		await updateSettings({ featuredAlbumId: linkOnly.id });
		expect(isIndexable((await getAlbumById(linkOnly.id))!)).toBe(true);
		expect((await listIndexableAlbums()).map((a) => a.slug)).toContain(linkOnly.slug);
		await updateSettings({ featuredAlbumId: null });
		expect(isIndexable((await getAlbumById(linkOnly.id))!)).toBe(false);
	});

	test('link-only, private, locked and expired albums are never indexed', async () => {
		const cases = {
			listed: await makeAlbum({ showOnHome: true }),
			linkOnly: await makeAlbum({ showOnHome: false }),
			private: await makeAlbum({ showOnHome: true, isPublic: false }),
			locked: await makeAlbum({ showOnHome: true, passwordHash: hashPassword('secret12') }),
			expired: await makeAlbum({ showOnHome: true, expiresAt: past() })
		};
		const indexed = (await listIndexableAlbums()).map((a) => a.slug);
		for (const [name, album] of Object.entries(cases)) {
			const expected = name === 'listed';
			expect(isIndexable(album), name).toBe(expected);
			expect(indexed.includes(album.slug), name).toBe(expected);
		}
	});
});

describe('covers', () => {
	test('falls back to the first photo, and follows a chosen one', async () => {
		const album = await makeAlbum();
		expect(await effectiveCoverId(album.id)).toBeNull();
		const first = await insertPhotoRow(album.id, { takenAt: '2026-01-01T10:00:00' });
		const second = await insertPhotoRow(album.id, { takenAt: '2026-01-02T10:00:00' });
		expect([first, second]).toContain(await effectiveCoverId(album.id));
		await setAlbumImage(album.id, 'cover', second);
		expect(await effectiveCoverId(album.id)).toBe(second);
	});
});

describe('album form', () => {
	const form = (fields: Record<string, string>) => {
		const data = new FormData();
		for (const [key, value] of Object.entries(fields)) data.set(key, value);
		return data;
	};

	test('a title is enough; the slug comes from it', async () => {
		const result = await parseAlbumForm(form({ title: 'Winter Formal 2026', is_public: 'on' }));
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.input).toMatchObject({
				title: 'Winter Formal 2026',
				slug: 'winter-formal-2026',
				isPublic: true,
				showOnHome: false,
				passwordHash: null,
				layout: 'grid',
				sortOrder: 'oldest',
				theme: null
			});
		}
	});

	test('reports what’s wrong and keeps what was typed', async () => {
		const noTitle = await parseAlbumForm(form({ title: '  ' }));
		expect(noTitle).toMatchObject({ ok: false, field: 'title' });
		const reserved = await parseAlbumForm(form({ title: 'Admin' }));
		expect(reserved).toMatchObject({ ok: false, field: 'slug' });
		if (!reserved.ok) expect(reserved.values.title).toBe('Admin');
	});

	test('passwords need six characters, and are hashed', async () => {
		const short = await parseAlbumForm(
			form({ title: 'P1', password_enabled: 'on', password: '12345' })
		);
		expect(short).toMatchObject({ ok: false, field: 'password' });
		const none = await parseAlbumForm(form({ title: 'P2', password_enabled: 'on' }));
		expect(none).toMatchObject({ ok: false, field: 'password' });
		const good = await parseAlbumForm(
			form({ title: 'P3', password_enabled: 'on', password: 'opensesame' })
		);
		expect(good.ok).toBe(true);
		if (good.ok) expect(await verifyPassword('opensesame', good.input.passwordHash)).toBe(true);
	});

	test('editing keeps the existing password when none is typed, and can remove it', async () => {
		const album = await makeAlbum({ passwordHash: hashPassword('original1') });
		const kept = await parseAlbumForm(
			form({ title: album.title, slug: album.slug, password_enabled: 'on' }),
			album
		);
		expect(kept.ok && kept.input.passwordHash).toBe(album.passwordHash);
		const removed = await parseAlbumForm(form({ title: album.title, slug: album.slug }), album);
		expect(removed.ok && removed.input.passwordHash).toBeNull();
	});

	test('unknown layouts, sorts, themes and schemes fall back to defaults', async () => {
		const result = await parseAlbumForm(
			form({
				title: 'Fallbacks',
				layout: 'carousel',
				sort_order: 'sideways',
				theme: 'no-such-theme',
				scheme: 'purple',
				album_date: '2026/01/01',
				expires_at: 'not a date'
			})
		);
		expect(result.ok && result.input).toMatchObject({
			layout: 'grid',
			sortOrder: 'oldest',
			theme: null,
			scheme: null,
			albumDate: null,
			expiresAt: null
		});
	});

	test('expiry is stored as an ISO instant', async () => {
		const result = await parseAlbumForm(form({ title: 'Expires', expires_at: '2030-01-01T12:00' }));
		expect(result.ok && result.input.expiresAt).toMatch(/^2030-01-01T\d{2}:00:00\.000Z$/);
	});
});

describe('delivery', () => {
	test('a job is ticked delivered once a linked public album has photos', async () => {
		const job = await makeBooking();
		const album = await makeAlbum({ isPublic: true });
		await linkAlbum(job.id, album.id);
		expect((await getBooking(job.id))!.delivered).toBe(false);
		await insertPhotoRow(album.id);
		await linkAlbum(job.id, album.id);
		expect((await getBooking(job.id))!.delivered).toBe(true);
	});

	test('a private album doesn’t deliver, nor does a cancelled job get ticked', async () => {
		const job = await makeBooking();
		const privateAlbum = await makeAlbum({ isPublic: false });
		await insertPhotoRow(privateAlbum.id);
		await linkAlbum(job.id, privateAlbum.id);
		expect((await getBooking(job.id))!.delivered).toBe(false);

		const cancelled = await makeBooking({ status: 'cancelled' });
		const album = await makeAlbum();
		await insertPhotoRow(album.id);
		await linkAlbum(cancelled.id, album.id);
		expect((await getBooking(cancelled.id))!.delivered).toBe(false);
	});
});
