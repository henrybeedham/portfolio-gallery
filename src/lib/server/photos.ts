import fsp from 'node:fs/promises';
import { all, get, placeholders, run, transaction, insert } from './db.js';
import { deliverJobsForAlbum } from './delivery.js';
import {
	cleanCaption,
	cleanKeywords,
	detectType,
	extractMetadata,
	ensureSmallThumbnails,
	generateVariants,
	newKey,
	orientedSize,
	withLocalFile,
	removePhotoFiles
} from './images.js';
import { splitJpeg, withMetadata } from './jpeg.js';
import { detectVideo, prepareVideo, probeVideo } from './video.js';
import { queuePlaceholder } from './placeholders.js';
import { forgetImages, openImages } from './cdn.js';
import { keys, storage, withImageUrls } from './storage/index.js';
import { queuePreview } from './video-preview.js';
import { seededShuffle } from '#lib/sort.js';
import type { AdminPhoto, PhotoItem, SortOrder, Tag } from '#lib/types.js';

export interface PhotoRow {
	id: number;
	album_id: number;
	key: string;
	ext: string;
	original_name: string;
	mime: string;
	size: number;
	width: number;
	height: number;
	taken_at: string | null;
	kind: string;
	/** Seconds, for videos. */
	duration: number | null;
	/** For videos: 1 when there's a smaller copy for the browser, 0 when the original plays. */
	preview: number | null;
	section_id: number | null;
	/** From the photo's metadata, used as its alt text. */
	caption: string | null;
	/** What Lightroom rendered the file from (see `matchesRender`), or null if it's not known. */
	render_fingerprint: string | null;
	/** A tiny blurred copy as a data URL (placeholders.ts), or null until it's made. */
	placeholder: string | null;
	downloads: number;
	opens: number;
	version: number;
	created_at: string;
}

export const PAGE_SIZE = 48;

export function getPhoto(id: number) {
	return get<PhotoRow>('SELECT * FROM photos WHERE id = ?', id);
}

export function getPhotoByKey(key: string) {
	return get<PhotoRow>('SELECT * FROM photos WHERE key = ?', key);
}

/* ------------------------------------------------------------------ ordering */

export function randomSeed() {
	return Math.floor(Math.random() * 2_000_000_000) + 1;
}

const CHRONO = 'COALESCE(p.taken_at, p.created_at)';

type View = { sort: SortOrder; tag: number | null; seed: number | null };

/**
 * The photos in an album view (filter + sort), in order, with their sections. Photos without a
 * section come first, then each section in turn, and the sort applies within each.
 */
export async function orderedPhotos(
	albumId: number,
	view: View
): Promise<{ id: number; section: number | null }[]> {
	const direction = view.sort === 'newest' ? 'DESC' : 'ASC';
	const join = view.tag ? 'JOIN photo_tags pt ON pt.photo_id = p.id AND pt.tag_id = ?' : '';
	const params = view.tag ? [view.tag, albumId] : [albumId];
	const rows = await all<{ id: number; section: number | null }>(
		`SELECT p.id, s.id AS section FROM photos p ${join}
		 LEFT JOIN sections s ON s.id = p.section_id
		 WHERE p.album_id = ?
		 ORDER BY s.id IS NOT NULL, s.position, s.id, ${CHRONO} ${direction}, p.id ${direction}`,
		...params
	);
	if (view.sort !== 'random') return rows;
	// Shuffle within each section, so the sections stay in their order.
	const result: typeof rows = [];
	for (let start = 0; start < rows.length;) {
		let end = start;
		while (end < rows.length && rows[end].section === rows[start].section) end++;
		result.push(
			...seededShuffle(rows.slice(start, end), (view.seed ?? 1) + (rows[start].section ?? 0))
		);
		start = end;
	}
	return result;
}

/** The ordered photo ids for an album view (filter + sort), used for pagination and prev/next. */
export async function orderedPhotoIds(albumId: number, view: View): Promise<number[]> {
	return (await orderedPhotos(albumId, view)).map((row) => row.id);
}

export type MediaType = { mime: string; ext: string; kind: 'photo' | 'video' };

/** What a file really is, whatever its name says: a supported photo or video, or null. */
export async function detectMedia(file: string): Promise<MediaType | null> {
	const image = await detectType(file);
	return image ? { ...image, kind: 'photo' } : await detectVideo(file);
}

function toItem(row: PhotoRow & { album_title?: string }): PhotoItem {
	if (row.kind === 'video') {
		const item: PhotoItem = { ...photoItem(row), kind: 'video', duration: row.duration };
		if (row.preview === 1) item.preview = true;
		return item;
	}
	return photoItem(row);
}

function photoItem(row: PhotoRow & { album_title?: string }): PhotoItem {
	const item: PhotoItem = {
		id: row.id,
		key: row.key,
		v: row.version,
		w: row.width,
		h: row.height,
		name: row.original_name,
		// The caption, or else the album's title: better for screen readers and search than a file name.
		alt: row.caption || row.album_title || ''
	};
	if (row.placeholder) item.placeholder = row.placeholder;
	if (row.section_id) item.section = row.section_id;
	return item;
}

/**
 * Loads photos by id, preserving the order of `ids`, for pages that show them (with their storage
 * URLs, `withImageUrls`): only call it for photos the visitor may see.
 */
export async function photoItems(ids: number[]): Promise<PhotoItem[]> {
	if (!ids.length) return [];
	const rows = await all<
		PhotoRow & {
			album_title: string;
			album_public: number;
			album_locked: number;
			album_expires: string | null;
		}
	>(
		`SELECT p.*, a.title AS album_title, a.is_public AS album_public,
			(a.password_hash IS NOT NULL)::int AS album_locked, a.expires_at AS album_expires
		 FROM photos p JOIN albums a ON a.id = p.album_id
		 WHERE p.id IN (${placeholders(ids.length)})`,
		...ids
	);
	const byId = new Map(rows.map((row) => [row.id, row]));
	const found = ids.map((id) => byId.get(id)).filter((row) => !!row);
	return withImageUrls(found.map(toItem), (_, index) =>
		openImages({
			isPublic: found[index].album_public === 1,
			locked: found[index].album_locked === 1,
			expiresAt: found[index].album_expires
		})
	);
}

export async function adminPhotos(albumId: number): Promise<AdminPhoto[]> {
	const rows = await all<PhotoRow>(
		`SELECT * FROM photos p WHERE p.album_id = ? ORDER BY ${CHRONO} ASC, p.id ASC`,
		albumId
	);
	const tagRows = await all<{ photo_id: number; tag_id: number }>(
		`SELECT pt.photo_id, pt.tag_id FROM photo_tags pt JOIN photos p ON p.id = pt.photo_id WHERE p.album_id = ?`,
		albumId
	);
	const tags = new Map<number, number[]>();
	for (const row of tagRows) {
		const list = tags.get(row.photo_id) ?? [];
		list.push(row.tag_id);
		tags.set(row.photo_id, list);
	}
	return rows.map((row) => ({
		...toItem(row),
		tags: tags.get(row.id) ?? [],
		size: row.size,
		downloads: row.downloads,
		opens: row.opens,
		takenAt: row.taken_at,
		createdAt: row.created_at
	}));
}

export async function photosForAlbum(albumId: number, ids?: number[]): Promise<PhotoRow[]> {
	if (ids) {
		if (!ids.length) return [];
		return all<PhotoRow>(
			`SELECT * FROM photos WHERE album_id = ? AND id IN (${placeholders(ids.length)})
			 ORDER BY ${CHRONO.replace(/p\./g, '')}, id`,
			albumId,
			...ids
		);
	}
	return all<PhotoRow>(
		`SELECT * FROM photos WHERE album_id = ? ORDER BY ${CHRONO.replace(/p\./g, '')}, id`,
		albumId
	);
}

/* ------------------------------------------------------------------- writes */

async function photoDetails(file: string, key: string) {
	const [{ width, height, placeholder }, metadata] = await Promise.all([
		generateVariants(file, key),
		extractMetadata(file)
	]);
	return {
		width,
		height,
		placeholder,
		takenAt: metadata.takenAt,
		caption: metadata.caption,
		keywords: metadata.keywords,
		duration: null
	};
}

async function videoDetails(file: string, key: string, hint?: VideoHint) {
	return { ...(await prepareVideo(file, key, hint)), caption: null, keywords: [] as string[] };
}

/**
 * A new photo or video's file: a temporary file on this machine, which becomes the original, or one
 * the browser uploaded straight to the storage (`uploads/…`), which is moved into place.
 */
export type Incoming = string | { stored: string; file?: string };

/** What the browser read from a video, for hosts without ffmpeg (serverless). */
export interface VideoHint {
	/** A frame, as JPEG or PNG. */
	poster?: Buffer;
	width?: number;
	height?: number;
	duration?: number | null;
}

/** Reads the incoming file's details, with a path on this machine for the tools that need one. */
async function readIncoming(source: Incoming, key: string, type: MediaType, hint?: VideoHint) {
	const work = async (file: string) => {
		const [details, stat] = await Promise.all([
			type.kind === 'video' ? videoDetails(file, key, hint) : photoDetails(file, key),
			fsp.stat(file)
		]);
		return { ...details, size: stat.size };
	};
	if (typeof source === 'string') return work(source);
	// Already downloaded by the caller, or fetched for the tools here.
	return source.file ? await work(source.file) : await withLocalFile(source.stored, work);
}

/** Puts the incoming file in place as the original. */
async function storeOriginal(source: Incoming, key: string, type: MediaType) {
	const store = storage();
	const target = keys.original(key, type.ext);
	if (typeof source === 'string') {
		await store.put(target, { file: source, move: true }, { contentType: type.mime });
	} else {
		await store.copy(source.stored, target);
		await store.delete([source.stored]);
	}
}

/**
 * Takes in a new photo or video: stores it as an original, generates thumbnails (a video's from its
 * poster frame) and records it in the database. A temporary file is moved into place; if anything
 * fails, it's left where it was for the caller.
 */
export async function addPhoto(
	albumId: number,
	source: Incoming,
	originalName: string,
	type: MediaType,
	/** `sectionId` must be one of the album's sections. */
	options: { sectionId?: number | null; video?: VideoHint } = {}
): Promise<AdminPhoto> {
	const key = newKey();
	try {
		const details = await readIncoming(source, key, type, options.video);
		await storeOriginal(source, key, type);

		const photoId = await transaction(async () => {
			const newId = await insert(
				`INSERT INTO photos (album_id, key, ext, original_name, mime, size, width, height, taken_at,
					kind, duration, section_id, caption, placeholder)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				albumId,
				key,
				type.ext,
				originalName,
				type.mime,
				details.size,
				details.width,
				details.height,
				details.takenAt,
				type.kind,
				details.duration,
				options.sectionId ?? null,
				details.caption,
				details.placeholder
			);
			await tagWithKeywords(albumId, newId, details.keywords);
			await deliverJobsForAlbum(albumId);
			return newId;
		});
		const row = (await getPhoto(photoId))!;
		if (row.kind === 'video') queuePreview(row.id);
		if (!row.placeholder) queuePlaceholder(row.id);
		return {
			...toItem(row),
			tags: (
				await all<{ tag_id: number }>('SELECT tag_id FROM photo_tags WHERE photo_id = ?', row.id)
			).map((tag) => tag.tag_id),
			size: row.size,
			downloads: 0,
			opens: 0,
			takenAt: row.taken_at,
			createdAt: row.created_at
		};
	} catch (error) {
		await removePhotoFiles(key, type.ext).catch(() => {});
		throw error;
	}
}

/**
 * Swaps a photo's file for a new one (an edit republished from Lightroom), keeping its id, tags,
 * downloads and any place as a cover or background.
 */
export async function replacePhoto(
	row: PhotoRow,
	source: Incoming,
	originalName: string,
	type: MediaType,
	options: { video?: VideoHint } = {}
): Promise<PhotoRow> {
	const key = newKey();
	try {
		const details = await readIncoming(source, key, type, options.video);
		await storeOriginal(source, key, type);
		await transaction(async () => {
			await run(
				`UPDATE photos SET key = ?, ext = ?, original_name = ?, mime = ?, size = ?, width = ?,
					height = ?, taken_at = ?, kind = ?, duration = ?, caption = ?, preview = NULL,
					placeholder = ?, render_fingerprint = NULL, version = version + 1
				 WHERE id = ?`,
				key,
				type.ext,
				originalName,
				type.mime,
				details.size,
				details.width,
				details.height,
				details.takenAt,
				type.kind,
				details.duration,
				details.caption,
				details.placeholder,
				row.id
			);
			await tagWithKeywords(row.album_id, row.id, details.keywords);
		});
	} catch (error) {
		await removePhotoFiles(key, type.ext).catch(() => {});
		throw error;
	}
	await removePhotoFiles(row.key, row.ext);
	forgetImages(row.album_id);
	if (type.kind === 'video') queuePreview(row.id);
	const updated = (await getPhoto(row.id))!;
	if (!updated.placeholder) queuePlaceholder(row.id);
	return updated;
}

/**
 * Gives a JPEG new embedded metadata (keywords, caption and so on) without replacing its image:
 * for a Lightroom republish where only the metadata changed. Returns null, changing nothing, when
 * the image itself differs from the one here, as `imageHash` shows (see jpeg.ts), so the whole
 * file has to be sent.
 */
export async function updateEmbeddedMetadata(
	row: PhotoRow,
	metadata: Buffer,
	imageHash: string
): Promise<PhotoRow | null> {
	if (row.kind !== 'photo' || row.mime !== 'image/jpeg') return null;
	const store = storage();
	const key = keys.original(row.key, row.ext);
	const original = await store.read(key);
	if (!original) return null;
	if (splitJpeg(original)?.imageHash !== imageHash.toLowerCase()) return null;
	const updated = withMetadata(original, metadata);
	if (!updated) return null;

	// Local storage writes it alongside and renames it over the original, so a download already
	// reading it carries on.
	await store.put(key, updated, { contentType: row.mime });
	await refreshMetadata(row);
	// The original's bytes changed, so its cached copies (immutable, by version) must not be used.
	await run('UPDATE photos SET version = version + 1 WHERE id = ?', row.id);
	return (await getPhoto(row.id))!;
}

/** A Lightroom render fingerprint: 32 hex digits. */
export function isFingerprint(value: unknown): value is string {
	return typeof value === 'string' && /^[0-9a-f]{32}$/i.test(value);
}

/** Records what Lightroom rendered this photo's file from, or forgets it. */
export async function setRenderFingerprint(photoId: number, fingerprint: string | null) {
	await run(
		'UPDATE photos SET render_fingerprint = ? WHERE id = ?',
		fingerprint?.toLowerCase() ?? null,
		photoId
	);
}

/** True if Lightroom would render `fingerprint` to the same image as the file here. */
export function matchesRender(row: PhotoRow, fingerprint: string) {
	return (
		row.kind === 'photo' &&
		row.render_fingerprint !== null &&
		row.render_fingerprint === fingerprint.toLowerCase()
	);
}

/**
 * Metadata read from the Lightroom catalogue rather than from a file, for a photo whose image
 * hasn't changed, so Lightroom needn't render it. Updated as `refreshMetadata` would from the
 * file; `takenAt` is only changed when given. The file keeps its old embedded metadata until it's
 * next replaced.
 */
export async function applyCatalogMetadata(
	row: PhotoRow,
	metadata: { caption: string | null; keywords: string[]; takenAt: string | null }
) {
	await transaction(async () => {
		await run(
			'UPDATE photos SET caption = ?, taken_at = COALESCE(?, taken_at) WHERE id = ?',
			cleanCaption(metadata.caption),
			metadata.takenAt,
			row.id
		);
		await tagWithKeywords(row.album_id, row.id, cleanKeywords(metadata.keywords));
	});
}

export async function deletePhotos(albumId: number, ids: number[]) {
	const rows = await photosForAlbum(albumId, ids);
	if (!rows.length) return 0;
	await transaction(async () => {
		const list = rows.map((row) => row.id);
		await run(
			`UPDATE albums SET cover_photo_id = NULL WHERE id = ? AND cover_photo_id IN (${placeholders(list.length)})`,
			albumId,
			...list
		);
		await run(
			`UPDATE albums SET background_photo_id = NULL WHERE id = ? AND background_photo_id IN (${placeholders(list.length)})`,
			albumId,
			...list
		);
		await run(`DELETE FROM photos WHERE id IN (${placeholders(list.length)})`, ...list);
	});
	await Promise.all(rows.map((row) => removePhotoFiles(row.key, row.ext)));
	forgetImages(albumId);
	return rows.length;
}

export async function deleteAlbum(albumId: number) {
	const rows = await photosForAlbum(albumId);
	await run('DELETE FROM albums WHERE id = ?', albumId);
	// Traffic rows aren't a foreign key (album 0 is the homepage).
	await run('DELETE FROM traffic_daily WHERE album_id = ?', albumId);
	for (const row of rows) await removePhotoFiles(row.key, row.ext);
	forgetImages(albumId);
}

export async function bumpVersion(photoId: number, fields: { width: number; height: number }) {
	await run(
		'UPDATE photos SET version = version + 1, width = ?, height = ?, placeholder = NULL WHERE id = ?',
		fields.width,
		fields.height,
		photoId
	);
	queuePlaceholder(photoId);
}

/**
 * Makes a photo's thumbnails, or a video's poster, again. A video's preview is made again in the
 * background.
 */
export function regenerateVariants(row: PhotoRow): Promise<{ width: number; height: number }> {
	return withLocalFile(keys.original(row.key, row.ext), async (file) => {
		if (row.kind !== 'video') return generateVariants(file, row.key);
		queuePreview(row.id, { force: true });
		return prepareVideo(file, row.key);
	});
}

/**
 * Photos added before the smaller thumbnails existed get them in the background, newest first and
 * one at a time, so visitors' requests (which make any still missing on demand) come first.
 */
export async function backfillSmallThumbnails() {
	if (!storage().local) return;
	const rows = await all<{ key: string; width: number; height: number }>(
		'SELECT key, width, height FROM photos ORDER BY id DESC'
	);
	for (const row of rows) await ensureSmallThumbnails(row.key, row.width, row.height);
}

export async function refreshMetadata(row: PhotoRow) {
	await withLocalFile(keys.original(row.key, row.ext), async (file) => {
		if (row.kind === 'video') {
			const [info, stat] = await Promise.all([probeVideo(file), fsp.stat(file)]);
			await run(
				'UPDATE photos SET size = ?, width = ?, height = ?, taken_at = ?, duration = ? WHERE id = ?',
				stat.size,
				info?.width || row.width,
				info?.height || row.height,
				info?.takenAt ?? row.taken_at,
				info?.duration ?? row.duration,
				row.id
			);
			return;
		}
		const [metadata, stat, size] = await Promise.all([
			extractMetadata(file),
			fsp.stat(file),
			orientedSize(file)
		]);
		await transaction(async () => {
			await run(
				'UPDATE photos SET size = ?, width = ?, height = ?, taken_at = ?, caption = ? WHERE id = ?',
				stat.size,
				size.width,
				size.height,
				metadata.takenAt,
				metadata.caption,
				row.id
			);
			await tagWithKeywords(row.album_id, row.id, metadata.keywords);
		});
	});
}

/* --------------------------------------------------------------------- tags */

export async function albumTags(albumId: number): Promise<Tag[]> {
	return all<Tag>(
		'SELECT id, name FROM tags WHERE album_id = ? ORDER BY lower(name), name',
		albumId
	);
}

export async function createTag(albumId: number, name: string): Promise<Tag> {
	const existing = await get<Tag>(
		'SELECT id, name FROM tags WHERE album_id = ? AND lower(name) = lower(?) ORDER BY id LIMIT 1',
		albumId,
		name
	);
	if (existing) return existing;
	const newId = await insert('INSERT INTO tags (album_id, name) VALUES (?, ?)', albumId, name);
	return { id: newId, name };
}

/**
 * Applies a photo's embedded keywords as album tags, creating any the album doesn't have yet.
 * Only ever adds: tags applied by hand, or keywords since removed in Lightroom, are left alone.
 */
async function tagWithKeywords(albumId: number, photoId: number, keywords: string[]) {
	for (const name of keywords) {
		const tag = await createTag(albumId, name);
		await run(
			'INSERT INTO photo_tags (photo_id, tag_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
			photoId,
			tag.id
		);
	}
}

export async function deleteTag(albumId: number, tagId: number) {
	await run('DELETE FROM tags WHERE id = ? AND album_id = ?', tagId, albumId);
}

export async function setTag(albumId: number, tagId: number, photoIds: number[], applied: boolean) {
	const tag = await get<{ id: number }>(
		'SELECT id FROM tags WHERE id = ? AND album_id = ?',
		tagId,
		albumId
	);
	if (!tag || !photoIds.length) return;
	const valid = (await photosForAlbum(albumId, photoIds)).map((row) => row.id);
	await transaction(async () => {
		for (const id of valid) {
			if (applied) {
				await run(
					'INSERT INTO photo_tags (photo_id, tag_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
					id,
					tagId
				);
			} else {
				await run('DELETE FROM photo_tags WHERE photo_id = ? AND tag_id = ?', id, tagId);
			}
		}
	});
}
