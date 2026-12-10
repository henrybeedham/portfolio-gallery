/** An album's life over HTTP: created, uploaded to, viewed, downloaded, locked, hidden and expired. */
import { beforeAll, describe, expect, test } from 'vitest';
import { makePhoto } from '../fixtures/images.js';
import { admin, Client, createAlbum, uploadFile } from './client.js';

interface UploadedPhoto {
	id: number;
	key: string;
	v: number;
	name: string;
}

let owner: Client;

async function upload(
	albumId: number,
	name: string,
	options: Parameters<typeof makePhoto>[0] = {}
) {
	const response = await uploadFile(owner, albumId, name, await makePhoto(options));
	expect(response.status, await response.clone().text()).toBe(200);
	return ((await response.json()) as { photo: UploadedPhoto }).photo;
}

beforeAll(async () => {
	owner = await admin();
});

describe('a public album', () => {
	let album: { id: number; slug: string };
	let photos: UploadedPhoto[];

	beforeAll(async () => {
		album = await createAlbum(owner, { title: 'Public Gallery Test', show_on_home: 'on' });
		photos = [
			await upload(album.id, 'one.jpg', { caption: 'First light', keywords: ['Portraits'] }),
			await upload(album.id, 'two.jpg', { color: '#cc3366' }),
			await upload(album.id, 'three.png', { format: 'png' })
		];
	});

	test('is listed on the homepage and in the sitemap', async () => {
		const visitor = new Client();
		const home = await (await visitor.get('/')).text();
		expect(home).toContain('Public Gallery Test');
		const sitemap = await (await visitor.get('/sitemap.xml')).text();
		expect(sitemap).toContain(`/${album.slug}`);
		expect(sitemap).toContain('<image:image>');
	});

	test('shows its photos to visitors, indexable', async () => {
		const response = await new Client().get(`/${album.slug}`);
		expect(response.status).toBe(200);
		expect(response.headers.get('x-robots-tag')).toBeNull();
		const html = await response.text();
		expect(html).toContain('Public Gallery Test');
		for (const photo of photos) expect(html).toContain(photo.key);
		expect(html).toContain('First light');
		expect(html).not.toContain('noindex');
	});

	test('pages its photos as JSON', async () => {
		const visitor = new Client();
		const page = await (await visitor.get(`/${album.slug}/photos?offset=1&limit=1`)).json();
		expect(page.total).toBe(3);
		expect(page.photos).toHaveLength(1);
		const ids = await (await visitor.get(`/${album.slug}/photos?ids`)).json();
		expect(ids.ids).toHaveLength(3);
	});

	test('each photo has its own page', async () => {
		const response = await new Client().get(`/${album.slug}/photo/${photos[0].id}`);
		expect(response.status).toBe(200);
		expect((await new Client().get(`/${album.slug}/photo/999999`)).status).toBe(404);
	});

	test('serves every size, cached publicly', async () => {
		const visitor = new Client();
		for (const variant of ['tiny', 'small', 'thumb', 'medium']) {
			const response = await visitor.get(`/media/${photos[0].key}/${variant}?v=${photos[0].v}`);
			expect(response.status, variant).toBe(200);
			expect(response.headers.get('content-type')).toBe('image/webp');
			expect(response.headers.get('cache-control')).toMatch(/^public/);
			expect(response.headers.get('etag')).toBeTruthy();
		}
		const original = await visitor.get(`/media/${photos[2].key}/original`);
		expect(original.headers.get('content-type')).toBe('image/png');
		expect(original.headers.get('cache-control')).toMatch(/^private/);
		expect((await visitor.get(`/media/${photos[0].key}/huge`)).status).toBe(404);
	});

	test('revalidates with ETags and serves byte ranges', async () => {
		const visitor = new Client();
		const url = `/media/${photos[0].key}/original`;
		const full = await visitor.get(url);
		const body = Buffer.from(await full.arrayBuffer());
		const etag = full.headers.get('etag')!;
		expect((await visitor.get(url, { 'if-none-match': etag })).status).toBe(304);

		const part = await visitor.get(url, { range: 'bytes=10-19' });
		expect(part.status).toBe(206);
		expect(part.headers.get('content-range')).toBe(`bytes 10-19/${body.length}`);
		expect(Buffer.from(await part.arrayBuffer()).equals(body.subarray(10, 20))).toBe(true);
		expect((await visitor.get(url, { range: `bytes=${body.length}-` })).status).toBe(416);
	});

	test('downloads a photo as an attachment with its name', async () => {
		const response = await new Client().get(`/media/${photos[0].key}/original?download=1`);
		expect(response.status).toBe(200);
		expect(response.headers.get('content-disposition')).toMatch(/^attachment;.*one\.jpg/);
		expect(response.headers.get('cache-control')).toMatch(/no-store/);
	});

	test('downloads the album, or a selection, as a ZIP', async () => {
		const visitor = new Client();
		const whole = await visitor.get(`/${album.slug}/download`);
		expect(whole.status).toBe(200);
		expect(whole.headers.get('content-type')).toBe('application/zip');
		const zip = Buffer.from(await whole.arrayBuffer());
		expect(zip.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
		expect(Number(whole.headers.get('content-length'))).toBe(zip.length);

		const resumed = await visitor.get(`/${album.slug}/download`, {
			range: `bytes=${zip.length - 100}-`
		});
		expect(resumed.status).toBe(206);
		expect(Buffer.from(await resumed.arrayBuffer()).equals(zip.subarray(zip.length - 100))).toBe(
			true
		);

		const selection = await visitor.json(`/${album.slug}/download`, { ids: [photos[1].id] });
		expect(selection.status).toBe(200);
		const small = Buffer.from(await selection.arrayBuffer());
		expect(small.length).toBeLessThan(zip.length);
		expect(small.includes(Buffer.from('two.jpg'))).toBe(true);
		expect(small.includes(Buffer.from('one.jpg'))).toBe(false);
	});

	test('a selection can’t reach into another album', async () => {
		const other = await createAlbum(owner, { title: 'Other Album For Zip' });
		const foreign = await upload(other.id, 'foreign-secret.jpg');
		const response = await new Client().json(`/${album.slug}/download`, { ids: [foreign.id] });
		expect(response.status).toBe(404);
	});

	test('records a view once shown', async () => {
		const response = await new Client().json(`/${album.slug}/view`, { referrer: '' });
		expect([200, 204]).toContain(response.status);
	});
});

describe('uploads', () => {
	let album: { id: number; slug: string };
	beforeAll(async () => {
		album = await createAlbum(owner, { title: 'Upload Protocol Test' });
	});

	test('arrive in pieces, and a piece out of order is told where to resume', async () => {
		const data = await makePhoto({ width: 1600, height: 1200 });
		const piece = Math.ceil(data.length / 3);
		const response = await uploadFile(owner, album.id, 'pieces.jpg', data, { chunk: piece });
		expect(response.status).toBe(200);

		const id = 'a'.repeat(32);
		const headers = (offset: number) => ({
			'content-type': 'application/octet-stream',
			'x-upload-id': id,
			'x-upload-offset': String(offset),
			'x-upload-size': String(data.length),
			'x-filename': 'resume.jpg'
		});
		const first = await owner.fetch(`/admin/api/albums/${album.id}/upload`, {
			method: 'POST',
			body: new Uint8Array(data.subarray(0, 100)),
			headers: headers(0)
		});
		expect(await first.json()).toEqual({ received: 100 });
		const skipped = await owner.fetch(`/admin/api/albums/${album.id}/upload`, {
			method: 'POST',
			body: new Uint8Array(data.subarray(500, 600)),
			headers: headers(500)
		});
		expect(skipped.status).toBe(409);
		expect(await skipped.json()).toEqual({ received: 100 });
	});

	test('refuse files that aren’t photos or videos', async () => {
		const response = await uploadFile(
			owner,
			album.id,
			'shell.php.jpg',
			Buffer.from('<?php system($_GET["c"]); ?>')
		);
		expect(response.status).toBe(415);
	});

	test('refuse bad upload headers', async () => {
		const response = await owner.fetch(`/admin/api/albums/${album.id}/upload`, {
			method: 'POST',
			body: new Uint8Array(10),
			headers: {
				'content-type': 'application/octet-stream',
				'x-upload-id': '../../etc',
				'x-upload-offset': '0',
				'x-upload-size': '10'
			}
		});
		expect(response.status).toBe(400);
	});

	test('keep path separators out of file names', async () => {
		const photo = await upload(album.id, '../../escape.jpg');
		expect(photo.name).not.toContain('/');
	});

	test('go to a section only if it’s the album’s own', async () => {
		const response = await uploadFile(owner, album.id, 'x.jpg', await makePhoto(), {
			headers: { 'x-section-id': '999999' }
		});
		expect(response.status).toBe(404);
	});
});

describe('a password-protected album', () => {
	let album: { id: number; slug: string };
	let cover: UploadedPhoto;
	let inside: UploadedPhoto;

	beforeAll(async () => {
		album = await createAlbum(owner, {
			title: 'Locked Gallery Test',
			show_on_home: 'on',
			password_enabled: 'on',
			password: 'open-sesame'
		});
		cover = await upload(album.id, 'cover.jpg');
		inside = await upload(album.id, 'inside.jpg');
		const response = await owner.json(`/admin/api/albums/${album.id}`, {
			action: 'set-cover',
			photoId: cover.id
		});
		expect(response.status).toBe(200);
	});

	test('is listed without its contents, and kept out of search engines', async () => {
		const visitor = new Client();
		const page = await visitor.get(`/${album.slug}`);
		expect(page.status).toBe(200);
		expect(page.headers.get('x-robots-tag')).toBe('noindex');
		const html = await page.text();
		expect(html).not.toContain(inside.key);
		expect(await (await visitor.get('/sitemap.xml')).text()).not.toContain(album.slug);
	});

	test('lets only the cover’s thumbnails through', async () => {
		const visitor = new Client();
		expect((await visitor.get(`/media/${cover.key}/thumb`)).status).toBe(200);
		expect((await visitor.get(`/media/${cover.key}/original`)).status).toBe(404);
		expect((await visitor.get(`/media/${inside.key}/thumb`)).status).toBe(404);
		expect((await visitor.get(`/${album.slug}/photos`)).status).toBe(403);
		expect((await visitor.get(`/${album.slug}/download`)).status).toBe(403);
	});

	test('a wrong password is refused; the right one opens it for this browser only', async () => {
		const visitor = new Client();
		const wrong = await visitor.form(`/${album.slug}?/unlock`, { password: 'nope' });
		expect(wrong.status).toBe(400);

		const right = await visitor.form(`/${album.slug}?/unlock`, {
			password: 'open-sesame',
			next: '//evil.example'
		});
		expect(right.status).toBe(303);
		expect(right.headers.get('location')).toBe(`/${album.slug}`);
		expect((await visitor.get(`/media/${inside.key}/original`)).status).toBe(200);
		expect(await (await visitor.get(`/${album.slug}`)).text()).toContain(inside.key);

		expect((await new Client().get(`/media/${inside.key}/original`)).status).toBe(404);
	});

	test('changing the password locks earlier visitors out again', async () => {
		const visitor = new Client();
		await visitor.form(`/${album.slug}?/unlock`, { password: 'open-sesame' });
		expect((await visitor.get(`/media/${inside.key}/thumb`)).status).toBe(200);

		const edit = await owner.form(`/admin/albums/${album.id}?/save`, {
			title: 'Locked Gallery Test',
			slug: album.slug,
			is_public: 'on',
			show_on_home: 'on',
			password_enabled: 'on',
			password: 'new-password'
		});
		expect([200, 303]).toContain(edit.status);
		expect((await visitor.get(`/media/${inside.key}/thumb`)).status).toBe(404);
	});

	test('admins see it without unlocking', async () => {
		expect((await owner.get(`/media/${inside.key}/original`)).status).toBe(200);
	});
});

describe('a private album', () => {
	let album: { id: number; slug: string };
	let photo: UploadedPhoto;

	beforeAll(async () => {
		album = await createAlbum(owner, { title: 'Private Gallery Test', is_public: '' });
		photo = await upload(album.id, 'private.jpg');
	});

	test('doesn’t exist for visitors', async () => {
		const visitor = new Client();
		expect((await visitor.get(`/${album.slug}`)).status).toBe(404);
		expect((await visitor.get(`/media/${photo.key}/thumb`)).status).toBe(404);
		expect((await visitor.get(`/${album.slug}/download`)).status).toBe(403);
		expect(await (await visitor.get('/')).text()).not.toContain('Private Gallery Test');
	});

	test('the admin can see it, and preview it as a visitor', async () => {
		expect((await owner.get(`/${album.slug}`)).status).toBe(200);
		expect((await owner.get(`/${album.slug}?preview`)).status).toBe(200);
	});

	test('making it public opens it', async () => {
		const response = await owner.json(`/admin/api/albums/${album.id}`, {
			action: 'set-public',
			isPublic: true
		});
		expect(response.status).toBe(200);
		expect((await new Client().get(`/${album.slug}`)).status).toBe(200);
	});
});

describe('an expired album', () => {
	test('says so, and serves nothing', async () => {
		const album = await createAlbum(owner, {
			title: 'Expired Gallery Test',
			expires_at: '2020-01-01T00:00'
		});
		const photo = await upload(album.id, 'old.jpg');
		const visitor = new Client();
		const page = await visitor.get(`/${album.slug}`);
		expect(page.status).toBe(200);
		const html = await page.text();
		expect(html).not.toContain(photo.key);
		expect(html.toLowerCase()).toContain('expired');
		expect((await visitor.get(`/media/${photo.key}/thumb`)).status).toBe(404);
		expect((await visitor.get(`/${album.slug}/download`)).status).toBe(403);
	});
});

describe('a link-only album', () => {
	test('is public but kept out of search engines and the homepage', async () => {
		const album = await createAlbum(owner, { title: 'Link Only Gallery Test' });
		const photo = await upload(album.id, 'link.jpg');
		const visitor = new Client();
		const page = await visitor.get(`/${album.slug}`);
		expect(page.status).toBe(200);
		expect(page.headers.get('x-robots-tag')).toBe('noindex');
		expect((await visitor.get(`/media/${photo.key}/thumb`)).headers.get('x-robots-tag')).toBe(
			'noindex'
		);
		expect(await (await visitor.get('/')).text()).not.toContain('Link Only Gallery Test');
		expect(await (await visitor.get('/sitemap.xml')).text()).not.toContain(album.slug);
		expect(await (await visitor.get('/robots.txt')).text()).not.toContain(album.slug);
	});
});

describe('album slugs', () => {
	test('reserved words are refused by the form', async () => {
		const response = await owner.form('/admin/albums/new', { title: 'Admin', is_public: 'on' });
		expect(response.status).toBe(400);
	});
});
