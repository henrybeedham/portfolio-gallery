/** Public pages are kept in memory on a server (page-cache.ts): a change has to show at once. */
import { beforeAll, describe, expect, test } from 'vitest';
import { makePhoto } from '../fixtures/images.js';
import { admin, Client, createAlbum, uploadFile } from './client.js';

let owner: Client;
const text = async (path: string, client = new Client()) => (await client.get(path)).text();

/** Saves the album's form, as its settings page does. */
const save = (id: number, fields: Record<string, string>) =>
	owner.action(`/admin/albums/${id}?/save`, { is_public: 'on', ...fields });

beforeAll(async () => {
	owner = await admin();
});

describe('a page every visitor is sent', () => {
	test('follows uploads, edits, passwords and hiding', async () => {
		const album = await createAlbum(owner, { title: 'Kept Page', show_on_home: 'on' });
		const path = `/${album.slug}`;
		const fields = { title: 'Kept Page', slug: album.slug, show_on_home: 'on' };
		expect(await text(path)).toBe(await text(path));
		expect(await text('/')).toContain('Kept Page');

		const uploaded = await uploadFile(owner, album.id, 'one.jpg', await makePhoto());
		const { photo } = (await uploaded.json()) as { photo: { key: string } };
		const open = await text(path);
		expect(open).toContain(photo.key);
		expect(open).toContain('one.jpg');

		await save(album.id, { ...fields, title: 'Renamed Page' });
		expect(await text(path)).toContain('Renamed Page');
		expect(await text('/')).toContain('Renamed Page');

		await save(album.id, { ...fields, password_enabled: 'on', password: 'open-sesame' });
		// The cover stays, for link previews; the photos don't.
		const locked = await text(path);
		expect(locked).toContain('status:"locked"');
		expect(locked).not.toContain('one.jpg');

		await owner.action(`/admin/albums/${album.id}?/save`, fields);
		expect((await new Client().get(path)).status).toBe(404);
		expect(await text('/')).not.toContain('Kept Page');
	});

	test('is never an admin’s, and keeps data requests and compression apart', async () => {
		const album = await createAlbum(owner, { title: 'Kept Apart' });
		const path = `/${album.slug}`;
		await text(path, owner);
		const page = await text(path);
		expect(page).toContain('isAdmin:false');
		expect(await text(path, owner)).toContain('isAdmin:true');

		const data = await new Client().get(`${path}/__data.json`);
		expect(data.headers.get('content-type')).toContain('json');
		const plain = await new Client().get(path, { 'accept-encoding': 'identity' });
		expect(plain.headers.get('content-encoding')).toBeNull();
		const zipped = await new Client().get(path, { 'accept-encoding': 'gzip' });
		expect(zipped.headers.get('content-encoding')).toBe('gzip');
		expect(await zipped.text()).toBe(await plain.text());
	});

	test('still shuffles for each visit', async () => {
		const album = await createAlbum(owner, { title: 'Kept Shuffled', sort_order: 'random' });
		const seeds = new Set<string>();
		for (let i = 0; i < 4; i++) {
			seeds.add(/seed:(\d+)/.exec(await text(`/${album.slug}`))?.[1] ?? 'none');
		}
		expect(seeds.size).toBeGreaterThan(1);
	});
});
