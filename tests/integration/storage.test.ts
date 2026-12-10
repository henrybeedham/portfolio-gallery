/**
 * Photos kept in an S3 bucket, on a server of its own: moving a site's files there from its disk,
 * serving them through signed URLs, and uploads straight from the browser. Runs when
 * TEST_S3_ENDPOINT, TEST_S3_ACCESS_KEY and TEST_S3_SECRET_KEY name an S3-compatible server (CI runs
 * RustFS).
 */
import { AwsClient } from 'aws4fetch';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { makePhoto } from '../fixtures/images.js';
import { startServer, TEST_ADMIN, type TestServer } from '../server.js';
import { Client, createAlbum, uploadFile } from './client.js';

const endpoint = process.env.TEST_S3_ENDPOINT;
const accessKeyId = process.env.TEST_S3_ACCESS_KEY ?? '';
const secretAccessKey = process.env.TEST_S3_SECRET_KEY ?? '';

describe.runIf(endpoint)('photos in an S3 bucket', () => {
	const bucket = `gallery-it-${Date.now()}`;
	const config = {
		kind: 's3',
		preset: 'other',
		endpoint,
		region: 'us-east-1',
		bucket,
		accessKeyId,
		secretAccessKey,
		pathStyle: true
	};
	let server: TestServer;
	let owner: Client;
	let album: { id: number; slug: string };
	let firstKey = '';

	beforeAll(async () => {
		const s3 = new AwsClient({ accessKeyId, secretAccessKey, service: 's3', region: 'us-east-1' });
		const created = await s3.fetch(`${endpoint}/${bucket}`, { method: 'PUT' });
		if (!created.ok) throw new Error(`Couldn’t create the bucket: ${await created.text()}`);
		server = await startServer();
		owner = new Client(server.url);
		await owner.form('/admin/login', TEST_ADMIN);
		album = await createAlbum(owner, { title: `Bucket ${Date.now()}` });
		// A photo while the site still keeps them on its disk.
		const uploaded = await uploadFile(owner, album.id, 'Before.jpg', await makePhoto());
		firstKey = (await uploaded.json()).photo.key;
	});

	afterAll(async () => {
		await server?.stop();
	});

	test('the settings are tested before anything is switched', async () => {
		const wrong = await owner.json('/admin/api/storage', {
			action: 'test',
			config: { ...config, secretAccessKey: 'not-the-secret' }
		});
		expect((await wrong.json()).problem).toBeTruthy();
		const right = await owner.json('/admin/api/storage', { action: 'test', config });
		expect(await right.json()).toMatchObject({ problem: null });
	});

	test('switching copies every file across, then serves from the bucket', async () => {
		const response = await owner.json('/admin/api/storage', {
			action: 'switch',
			config,
			copy: true
		});
		expect(response.status, await response.clone().text()).toBe(200);
		const { job } = await response.json();
		expect(job.total).toBeGreaterThan(4);
		let status = job;
		for (let i = 0; i < 100 && status.status === 'running'; i++) {
			await new Promise((resolve) => setTimeout(resolve, 200));
			status = (await (await owner.get(`/admin/api/jobs/${job.id}`)).json()).job;
		}
		expect(status).toMatchObject({ status: 'done', failed: 0 });

		const thumb = await owner.get(`/media/${firstKey}/thumb`);
		expect(thumb.status).toBe(302);
		const location = thumb.headers.get('location')!;
		expect(location.startsWith(`${endpoint}/${bucket}/`)).toBe(true);
		const image = await fetch(location);
		expect(image.status).toBe(200);
		expect(image.headers.get('content-type')).toBe('image/webp');
	});

	test('pages may play videos from the bucket and the admin may upload to it', async () => {
		const page = await owner.get(`/${album.slug}`);
		const csp = page.headers.get('content-security-policy') ?? '';
		expect(csp).toMatch(new RegExp(`media-src [^;]*${new URL(endpoint!).origin}`));
		const admin = await owner.get('/admin');
		expect(admin.headers.get('content-security-policy')).toMatch(
			new RegExp(`connect-src [^;]*${new URL(endpoint!).origin}`)
		);
	});

	test('the browser uploads straight to the bucket, and the app takes it in', async () => {
		const data = await makePhoto({ width: 900, height: 600 });
		const start = await owner.json(`/admin/api/albums/${album.id}/upload/direct`, {
			action: 'start',
			name: 'Direct.jpg',
			type: 'image/jpeg',
			size: data.length
		});
		const plan = await start.json();
		expect(plan).toMatchObject({ mode: 'direct', method: 'PUT' });
		const put = await fetch(plan.url, {
			method: 'PUT',
			body: new Uint8Array(data),
			headers: plan.headers
		});
		expect(put.ok).toBe(true);

		const finish = await owner.json(`/admin/api/albums/${album.id}/upload/direct`, {
			action: 'finish',
			key: plan.key,
			name: 'Direct.jpg'
		});
		expect(finish.status, await finish.clone().text()).toBe(200);
		const { photo } = await finish.json();
		expect(photo).toMatchObject({ name: 'Direct.jpg', w: 900, h: 600 });

		const original = await owner.get(`/media/${photo.key}/original?download`);
		expect(original.status).toBe(302);
		const file = await fetch(original.headers.get('location')!);
		expect(Buffer.from(await file.arrayBuffer()).equals(data)).toBe(true);
	});

	test('an upload that isn’t a photo is refused and removed', async () => {
		const start = await owner.json(`/admin/api/albums/${album.id}/upload/direct`, {
			action: 'start',
			name: 'notes.txt',
			type: 'text/plain',
			size: 5
		});
		const plan = await start.json();
		await fetch(plan.url, { method: 'PUT', body: 'hello', headers: plan.headers });
		const finish = await owner.json(`/admin/api/albums/${album.id}/upload/direct`, {
			action: 'finish',
			key: plan.key,
			name: 'notes.txt'
		});
		expect(finish.status).toBe(415);
		const again = await owner.json(`/admin/api/albums/${album.id}/upload/direct`, {
			action: 'finish',
			key: plan.key,
			name: 'notes.txt'
		});
		expect(again.status).toBe(404);
	});

	test('backups are kept in the bucket too', async () => {
		const created = await owner.json('/admin/api/backups', { action: 'create' });
		const { name } = await created.json();
		const download = await owner.get(`/admin/api/backups/${name}`);
		expect(download.status).toBe(302);
		expect((await fetch(download.headers.get('location')!)).status).toBe(200);
	});

	test('a whole-album ZIP streams from the bucket', async () => {
		const zip = await new Client(server.url).get(`/${album.slug}/download`);
		expect(zip.status).toBe(200);
		expect((await zip.arrayBuffer()).byteLength).toBeGreaterThan(1000);
	});
});
