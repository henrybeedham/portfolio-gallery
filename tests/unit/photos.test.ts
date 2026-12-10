/** Uploading real (generated) photos: types, thumbnails, metadata, ordering, sections and ZIPs. */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, test } from 'vitest';
import { paths } from '#lib/server/config.js';
import { keys, localPath, type Variant } from '#lib/server/storage/index.js';

/** Where local storage keeps a photo's files, as the tests look for them on disk. */
const originalPath = (key: string, ext: string) => localPath(keys.original(key, ext))!;
const variantPath = (key: string, variant: Variant) => localPath(keys.variant(key, variant))!;
import {
	adminPhotos,
	albumTags,
	deletePhotos,
	detectMedia,
	getPhoto,
	orderedPhotoIds,
	orderedPhotos,
	photoItems,
	photosForAlbum,
	setTag,
	createTag
} from '#lib/server/photos.js';
import {
	adminSections,
	albumSections,
	assignSection,
	createSection,
	deleteSection,
	reorderSections,
	updateSection
} from '#lib/server/sections.js';
import { photoZipFiles, zipResponse } from '#lib/server/zip.js';
import { makePhoto, writePhoto } from '../fixtures/images.js';
import { insertPhotoRow, makeAlbum, uploadPhoto } from './helpers.js';

describe('detecting media', () => {
	test('reads the real type, whatever the name says', async () => {
		const dir = path.join(paths.tmp, 'detect');
		const png = await writePhoto(dir, 'looks-like.jpg', { format: 'png' });
		expect(await detectMedia(png)).toEqual({ mime: 'image/png', ext: 'png', kind: 'photo' });
		const webp = await writePhoto(dir, 'photo.webp', { format: 'webp' });
		expect(await detectMedia(webp)).toMatchObject({ mime: 'image/webp', kind: 'photo' });
	});

	test('refuses things that aren’t photos or videos', async () => {
		const file = path.join(paths.tmp, 'not-a-photo.jpg');
		fs.writeFileSync(file, '<?php echo "hello"; ?>');
		expect(await detectMedia(file)).toBeNull();
		const svg = path.join(paths.tmp, 'image.svg');
		fs.writeFileSync(
			svg,
			'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
		);
		expect(await detectMedia(svg)).toBeNull();
	});
});

describe('adding a photo', () => {
	test('stores the original, makes every thumbnail and reads its metadata', async () => {
		const album = await makeAlbum({ title: 'Metadata' });
		const photo = await uploadPhoto(album.id, 'IMG_0001.jpg', {
			width: 1200,
			height: 800,
			caption: 'The first dance',
			keywords: ['Dance', 'Evening'],
			takenAt: '2026:03:14 19:30:00'
		});
		expect(photo).toMatchObject({ name: 'IMG_0001.jpg', w: 1200, h: 800, alt: 'The first dance' });
		expect(photo.takenAt).toMatch(/^2026-03-14T19:30/);

		const row = (await getPhoto(photo.id))!;
		expect(fs.existsSync(originalPath(row.key, row.ext))).toBe(true);
		for (const variant of ['tiny', 'small', 'thumb', 'medium'] as const) {
			const file = variantPath(row.key, variant);
			expect(fs.existsSync(file), variant).toBe(true);
			const meta = await sharp(file).metadata();
			expect(meta.format).toBe('webp');
			expect(Math.max(meta.width!, meta.height!)).toBeLessThanOrEqual(2048);
		}

		// Keywords become album tags on the photo.
		const tags = (await albumTags(album.id)).map((tag) => tag.name);
		expect(tags).toEqual(['Dance', 'Evening']);
		expect(photo.tags).toHaveLength(2);
	});

	test('a turned photo is stored with its upright size', async () => {
		const album = await makeAlbum();
		const photo = await uploadPhoto(album.id, 'portrait.jpg', {
			width: 900,
			height: 600,
			orientation: 6
		});
		expect([photo.w, photo.h]).toEqual([600, 900]);
		const thumb = await sharp(variantPath(photo.key, 'thumb')).metadata();
		expect(thumb.height!).toBeGreaterThan(thumb.width!);
	});

	test('a photo with no caption takes the album’s title as its alt text on public pages', async () => {
		const album = await makeAlbum({ title: 'Spring Formal' });
		const photo = await uploadPhoto(album.id, 'plain.jpg');
		expect((await photoItems([photo.id]))[0].alt).toBe('Spring Formal');
	});

	test('deleting photos removes their files', async () => {
		const album = await makeAlbum();
		const photo = await uploadPhoto(album.id, 'doomed.jpg');
		const row = (await getPhoto(photo.id))!;
		await deletePhotos(album.id, [photo.id]);
		expect(await getPhoto(photo.id)).toBeUndefined();
		expect(fs.existsSync(originalPath(row.key, row.ext))).toBe(false);
		expect(fs.existsSync(variantPath(row.key, 'thumb'))).toBe(false);
	});

	test('photos can’t be deleted or tagged through another album', async () => {
		const mine = await makeAlbum();
		const theirs = await makeAlbum();
		const photo = await insertPhotoRow(theirs.id);
		await deletePhotos(mine.id, [photo]);
		expect(await getPhoto(photo)).toBeDefined();
		const tag = await createTag(mine.id, 'Mine');
		await setTag(mine.id, tag.id, [photo], true);
		expect((await adminPhotos(theirs.id))[0].tags).toEqual([]);
	});
});

describe('order and sections', () => {
	test('oldest, newest and seeded random', async () => {
		const album = await makeAlbum();
		const a = await insertPhotoRow(album.id, { takenAt: '2026-01-01T10:00:00' });
		const b = await insertPhotoRow(album.id, { takenAt: '2026-01-03T10:00:00' });
		const c = await insertPhotoRow(album.id, { takenAt: '2026-01-02T10:00:00' });
		expect(await orderedPhotoIds(album.id, { sort: 'oldest', tag: null, seed: null })).toEqual([
			a,
			c,
			b
		]);
		expect(await orderedPhotoIds(album.id, { sort: 'newest', tag: null, seed: null })).toEqual([
			b,
			c,
			a
		]);
		const random = await orderedPhotoIds(album.id, { sort: 'random', tag: null, seed: 7 });
		expect(random).toEqual(await orderedPhotoIds(album.id, { sort: 'random', tag: null, seed: 7 }));
		expect([...random].sort()).toEqual([a, b, c].sort());
	});

	test('a tag filters the view', async () => {
		const album = await makeAlbum();
		const a = await insertPhotoRow(album.id);
		await insertPhotoRow(album.id);
		const tag = await createTag(album.id, 'Favourites');
		expect((await createTag(album.id, 'favourites')).id).toBe(tag.id);
		await setTag(album.id, tag.id, [a], true);
		expect(await orderedPhotoIds(album.id, { sort: 'oldest', tag: tag.id, seed: null })).toEqual([
			a
		]);
	});

	test('unsectioned photos come first, then each section in its order', async () => {
		const album = await makeAlbum();
		const day1 = (await createSection(album.id, { title: '  Day 1  ', description: 'Film' }))!;
		const day2 = (await createSection(album.id, { title: 'Day 2' }))!;
		expect(await createSection(album.id, { title: '   ' })).toBeNull();
		expect(day1.title).toBe('Day 1');

		const loose = await insertPhotoRow(album.id, { takenAt: '2026-01-09T00:00:00' });
		const d2 = await insertPhotoRow(album.id, {
			takenAt: '2026-01-01T00:00:00',
			sectionId: day2.id
		});
		const d1 = await insertPhotoRow(album.id, {
			takenAt: '2026-01-05T00:00:00',
			sectionId: day1.id
		});

		const view = { sort: 'oldest' as const, tag: null, seed: null };
		expect(await orderedPhotos(album.id, view)).toEqual([
			{ id: loose, section: null },
			{ id: d1, section: day1.id },
			{ id: d2, section: day2.id }
		]);

		await reorderSections(album.id, [day2.id, 999]);
		expect((await albumSections(album.id)).map((s) => s.id)).toEqual([day2.id, day1.id]);
		expect(await orderedPhotoIds(album.id, view)).toEqual([loose, d2, d1]);

		// Random keeps sections in order and shuffles within them.
		const random = await orderedPhotos(album.id, { sort: 'random', tag: null, seed: 3 });
		expect(random.map((r) => r.section)).toEqual([null, day2.id, day1.id]);
	});

	test('moving photos between sections stays within the album', async () => {
		const album = await makeAlbum();
		const other = await makeAlbum();
		const section = (await createSection(album.id, { title: 'Ceremony' }))!;
		const foreignSection = (await createSection(other.id, { title: 'Theirs' }))!;
		const photo = await insertPhotoRow(album.id);
		const foreignPhoto = await insertPhotoRow(other.id);

		expect(await assignSection(album.id, section.id, [photo, foreignPhoto])).toBe(1);
		expect(await assignSection(album.id, foreignSection.id, [photo])).toBe(0);
		expect((await adminSections(album.id))[0]).toMatchObject({ id: section.id });
		expect(await updateSection(other.id, section.id, { title: 'Hijack' })).toBe(false);
		expect(await updateSection(album.id, section.id, { title: 'Vows' })).toBe(true);

		await deleteSection(album.id, section.id);
		expect((await getPhoto(photo))?.section_id).toBeNull();
	});
});

/** Reads the names and sizes from a ZIP's central directory. */
function zipEntries(zip: Buffer) {
	const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
	expect(eocd).toBeGreaterThan(0);
	const count = zip.readUInt16LE(eocd + 10);
	let offset = zip.readUInt32LE(eocd + 16);
	const entries: { name: string; size: number }[] = [];
	for (let i = 0; i < count; i++) {
		expect(zip.readUInt32LE(offset)).toBe(0x02014b50);
		const size = zip.readUInt32LE(offset + 24);
		const nameLength = zip.readUInt16LE(offset + 28);
		const extra = zip.readUInt16LE(offset + 30);
		const comment = zip.readUInt16LE(offset + 32);
		entries.push({ name: zip.subarray(offset + 46, offset + 46 + nameLength).toString(), size });
		offset += 46 + nameLength + extra + comment;
	}
	return entries;
}

describe('ZIP downloads', () => {
	test('names are unique, folders follow sections, and the archive is whole', async () => {
		const album = await makeAlbum({ title: 'Zip Test' });
		const section = (await createSection(album.id, { title: 'Day 1: Film / Digital' }))!;
		const a = await uploadPhoto(album.id, 'IMG_1.jpg');
		const b = await uploadPhoto(album.id, 'img_1.JPG');
		const c = await uploadPhoto(album.id, '../C:/evil.jpg');
		await assignSection(album.id, section.id, [c.id]);

		const rows = await photosForAlbum(album.id);
		const files = photoZipFiles(rows, (row) => (row.section_id ? section.title : null));
		const names = files.map((f) => f.name);
		expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(3);
		expect(names.some((n) => n.includes(' (2)'))).toBe(true);
		for (const name of names) {
			expect(name).not.toMatch(/(^|\/)\.\.(\/|$)|^[a-z]:|^\//i);
		}

		const response = await zipResponse(new Request('http://x/'), files, 'Zip Test.zip');
		expect(response.status).toBe(200);
		const body = Buffer.from(await response.arrayBuffer());
		expect(Number(response.headers.get('content-length'))).toBe(body.length);
		const entries = zipEntries(body);
		expect(entries.map((e) => e.name).sort()).toEqual([...names].sort());
		for (const row of [a, b, c]) {
			const original = (await getPhoto(row.id))!;
			expect(entries.some((e) => e.size === original.size)).toBe(true);
		}

		// A resumed download gets exactly the rest of the same bytes.
		const from = Math.floor(body.length / 2);
		const resumed = await zipResponse(
			new Request('http://x/', { headers: { range: `bytes=${from}-` } }),
			files,
			'Zip Test.zip'
		);
		expect(resumed.status).toBe(206);
		expect(Buffer.from(await resumed.arrayBuffer()).equals(body.subarray(from))).toBe(true);
	});

	test('a missing original is left out rather than breaking the archive', async () => {
		const album = await makeAlbum();
		const photo = await uploadPhoto(album.id, 'present.jpg');
		const ghost = await insertPhotoRow(album.id, { name: 'ghost.jpg' });
		const files = photoZipFiles(await photosForAlbum(album.id));
		const response = await zipResponse(new Request('http://x/'), files, 'x.zip');
		const entries = zipEntries(Buffer.from(await response.arrayBuffer()));
		expect(entries.map((e) => e.name)).toEqual([photo.name]);
		expect(await getPhoto(ghost)).toBeDefined();
	});
});

test('makePhoto fixtures are real JPEGs', async () => {
	const buffer = await makePhoto({ width: 10, height: 10 });
	expect(buffer.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
});
