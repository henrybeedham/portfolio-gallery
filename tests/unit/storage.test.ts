/**
 * The storage drivers. Local storage always; an S3 bucket when TEST_S3_ENDPOINT points at an
 * S3-compatible server, with TEST_S3_ACCESS_KEY and TEST_S3_SECRET_KEY (CI runs RustFS, which checks
 * signatures as S3 does).
 */
import { AwsClient } from 'aws4fetch';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { paths } from '#lib/server/config.js';
import { deletePhotos, getPhoto, photosForAlbum } from '#lib/server/photos.js';
import {
	keys,
	photoKeys,
	saveStorageConfig,
	storage,
	storageCsp
} from '#lib/server/storage/index.js';
import { photoZipFiles, zipResponse } from '#lib/server/zip.js';
import { makeAlbum, uploadPhoto } from './helpers.js';
import { localStorage } from '#lib/server/storage/local.js';
import { s3Storage } from '#lib/server/storage/s3.js';
import type { Storage } from '#lib/server/storage/types.js';
import { signedUrlWindow } from '#lib/server/storage/window.js';

async function text(stream: NodeJS.ReadableStream | null) {
	if (!stream) return null;
	const chunks: Buffer[] = [];
	for await (const chunk of stream) chunks.push(Buffer.from(chunk as Buffer));
	return Buffer.concat(chunks).toString();
}

async function collect(iterable: AsyncIterable<{ key: string; size: number }>) {
	const found: { key: string; size: number }[] = [];
	for await (const item of iterable) found.push({ key: item.key, size: item.size });
	return found;
}

/** What every driver must do the same way. */
function behavesLikeStorage(name: string, make: () => Storage) {
	describe(name, () => {
		test('saves, reads, streams from an offset and deletes', async () => {
			const store = make();
			await store.put('photos/test/a.txt', Buffer.from('hello world'), {
				contentType: 'text/plain'
			});
			expect((await store.read('photos/test/a.txt'))?.toString()).toBe('hello world');
			expect((await store.stat('photos/test/a.txt'))?.size).toBe(11);
			expect(await text(await store.stream('photos/test/a.txt', 6))).toBe('world');
			await store.delete(['photos/test/a.txt', 'photos/test/never-there.txt']);
			expect(await store.read('photos/test/a.txt')).toBeNull();
			expect(await store.stat('photos/test/a.txt')).toBeNull();
			expect(await store.stream('photos/test/a.txt')).toBeNull();
		});

		test('takes a file from this machine, moving it when asked', async () => {
			const store = make();
			fs.mkdirSync(paths.tmp, { recursive: true });
			const file = path.join(paths.tmp, `${name}-move.bin`);
			fs.writeFileSync(file, Buffer.alloc(300_000, 7));
			await store.put(
				'photos/test/moved.bin',
				{ file, move: true },
				{
					contentType: 'application/octet-stream'
				}
			);
			expect(fs.existsSync(file)).toBe(false);
			expect((await store.read('photos/test/moved.bin'))?.equals(Buffer.alloc(300_000, 7))).toBe(
				true
			);
		});

		test('copies and lists by prefix', async () => {
			const store = make();
			await store.put('list/x/1.txt', Buffer.from('1'), { contentType: 'text/plain' });
			await store.put('list/x/2.txt', Buffer.from('22'), { contentType: 'text/plain' });
			await store.put('list/y/3.txt', Buffer.from('333'), { contentType: 'text/plain' });
			await store.copy('list/x/2.txt', 'list/y/copy.txt');
			expect((await store.read('list/y/copy.txt'))?.toString()).toBe('22');
			expect(await collect(store.list('list/x/'))).toEqual([
				{ key: 'list/x/1.txt', size: 1 },
				{ key: 'list/x/2.txt', size: 2 }
			]);
			expect((await collect(store.list('list/'))).map((o) => o.key).sort()).toEqual([
				'list/x/1.txt',
				'list/x/2.txt',
				'list/y/3.txt',
				'list/y/copy.txt'
			]);
		});

		test('passes its own test', async () => {
			expect(await make().test()).toBeNull();
		});
	});
}

behavesLikeStorage('local storage', () => localStorage(paths.root));

describe('local storage', () => {
	test('keys can’t leave the data folder', async () => {
		const store = localStorage(paths.root);
		await expect(store.read('../outside.txt')).rejects.toThrow(/Bad storage key/);
	});

	test('serves files with byte ranges', async () => {
		const store = localStorage(paths.root);
		await store.put('photos/test/range.txt', Buffer.from('0123456789'), {
			contentType: 'text/plain'
		});
		const response = await store.serve(
			new Request('http://x/', { headers: { range: 'bytes=2-4' } }),
			'photos/test/range.txt',
			{ type: 'text/plain', cacheControl: 'no-store' }
		);
		expect(response?.status).toBe(206);
		expect(await response?.text()).toBe('234');
	});
});

describe('signed URLs', () => {
	test('stay the same for hours, so browsers can cache what they point to', () => {
		const at = Date.UTC(2026, 11, 10, 9, 15);
		const a = signedUrlWindow(undefined, undefined, at);
		const b = signedUrlWindow(undefined, undefined, at + 2 * 60 * 60 * 1000);
		expect(a.datetime).toBe('20261210T060000Z');
		expect(b.datetime).toBe(a.datetime);
		// Always at least six hours left, and the redirect is kept for less than that.
		expect(a.until - at).toBeGreaterThanOrEqual(6 * 60 * 60 * 1000);
		expect(a.cacheSeconds * 1000).toBeLessThan(a.until - at);
	});
});

describe('the CSP', () => {
	test('lets only the admin upload to a Blob store, and the key tells the two apart', async () => {
		await saveStorageConfig({ kind: 'blob', token: 'vercel_blob_rw_test_secret' });
		try {
			const visitor = storageCsp(false);
			const admin = storageCsp(true);
			expect(visitor.connect).toEqual([]);
			expect(admin.connect).toContain('https://vercel.com');
			expect(admin.media).toEqual(visitor.media);
			// The page reloads when this changes (signing in), to pick up the admin's policy.
			expect(admin.key).not.toBe(visitor.key);
			expect(admin.key).not.toContain('secret');
		} finally {
			await saveStorageConfig({ kind: 'local' });
		}
		expect(storageCsp(true)).toEqual({ media: [], connect: [], key: '|' });
	});
});

const endpoint = process.env.TEST_S3_ENDPOINT;

describe.runIf(endpoint)('an S3 bucket', () => {
	const config = {
		kind: 's3' as const,
		preset: 'other',
		endpoint: endpoint!,
		region: 'us-east-1',
		bucket: `gallery-test-${Date.now()}`,
		accessKeyId: process.env.TEST_S3_ACCESS_KEY ?? 'test',
		secretAccessKey: process.env.TEST_S3_SECRET_KEY ?? 'test',
		pathStyle: true
	};
	const signed = new AwsClient({
		accessKeyId: config.accessKeyId,
		secretAccessKey: config.secretAccessKey,
		service: 's3',
		region: config.region
	});
	// Small parts, so a modest file goes up in several.
	const make = () =>
		s3Storage(config, { multipartOver: 5 * 1024 * 1024, partSize: 5 * 1024 * 1024 });

	test('is created for the tests', async () => {
		const response = await signed.fetch(`${endpoint}/${config.bucket}`, { method: 'PUT' });
		expect(response.ok, await response.clone().text()).toBe(true);
	});

	behavesLikeStorage('S3', make);

	test('large files go up in parts', async () => {
		const file = path.join(paths.tmp, 'big.bin');
		const data = Buffer.alloc(12 * 1024 * 1024);
		for (let i = 0; i < data.length; i += 4096) data[i] = i % 251;
		fs.writeFileSync(file, data);
		await make().put('photos/test/big.bin', { file }, { contentType: 'application/octet-stream' });
		expect((await make().read('photos/test/big.bin'))?.equals(data)).toBe(true);
	});

	test('visitors are sent to a signed URL that serves the file with its name', async () => {
		const store = make();
		await store.put('photos/test/serve.jpg', Buffer.from('jpeg bytes'), {
			contentType: 'image/jpeg'
		});
		const response = await store.serve(new Request('http://x/'), 'photos/test/serve.jpg', {
			type: 'image/jpeg',
			cacheControl: 'private, max-age=60',
			disposition: 'attachment; filename="Holiday.jpg"'
		});
		expect(response?.status).toBe(302);
		const location = response!.headers.get('location')!;
		expect(location).toContain('X-Amz-Signature=');
		expect(new URL(location).searchParams.get('response-content-disposition')).toContain(
			'Holiday.jpg'
		);
		const file = await fetch(location);
		expect(await file.text()).toBe('jpeg bytes');
	});

	test('the browser can upload straight to a presigned URL', async () => {
		const upload = await make().directUpload('uploads/abc/photo.jpg', 'image/jpeg', 5);
		expect(upload?.method).toBe('PUT');
		const response = await fetch(upload!.url, {
			method: 'PUT',
			body: 'image',
			headers: upload!.headers
		});
		expect(response.ok).toBe(true);
		expect((await make().read('uploads/abc/photo.jpg'))?.toString()).toBe('image');
	});

	test('lets the site upload to it (CORS), keeping the bucket’s other rules', async () => {
		const store = s3Storage(config) as ReturnType<typeof s3Storage>;
		expect(await store.configureCors('https://photos.example.com')).toBeNull();
		expect(await store.configureCors('https://photos.example.com')).toBeNull();
		expect(await store.configureCors('https://other.example.com')).toBeNull();
		const cors = await (await signed.fetch(`${endpoint}/${config.bucket}?cors`)).text();
		expect(cors).toContain('https://photos.example.com');
		expect(cors).toContain('https://other.example.com');
		expect(cors.match(/<CORSRule>/g)).toHaveLength(2);
	});

	test('as the site’s storage, photos and their thumbnails live in the bucket', async () => {
		await saveStorageConfig(config);
		try {
			expect(storage().kind).toBe('s3');
			const album = await makeAlbum();
			const photo = await uploadPhoto(album.id, 'Bucket.jpg', { width: 1200, height: 800 });
			const row = (await getPhoto(photo.id))!;
			expect(row.placeholder).toMatch(/^data:image\/webp;base64,/);
			for (const key of photoKeys(row.key, row.ext).slice(0, 5)) {
				expect(await make().stat(key), key).not.toBeNull();
			}
			// Nothing was left on this machine's disk.
			expect(fs.existsSync(path.join(paths.root, keys.original(row.key, row.ext)))).toBe(false);

			const zip = await zipResponse(
				new Request('http://x/'),
				photoZipFiles(await photosForAlbum(album.id)),
				'x.zip'
			);
			expect((await zip.arrayBuffer()).byteLength).toBeGreaterThan(row.size);

			await deletePhotos(album.id, [row.id]);
			expect(await make().stat(keys.original(row.key, row.ext))).toBeNull();
		} finally {
			await saveStorageConfig({ kind: 'local' });
		}
	});

	test('a wrong bucket fails its test with a reason', async () => {
		const wrong = s3Storage({ ...config, bucket: 'does-not-exist-anywhere' });
		expect(await wrong.test()).toMatch(/NoSuchBucket|404/);
	});
});
