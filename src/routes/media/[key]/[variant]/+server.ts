import { error } from '@sveltejs/kit';
import { effectiveCoverId, getAlbumById, isIndexable, type Album } from '#lib/server/albums.js';
import { albumAccess } from '#lib/server/access.js';
import { recordPhotoDownload, visitOf } from '#lib/server/analytics.js';
import { keptImage } from '#lib/server/cdn.js';
import { isContinuation } from '#lib/server/files.js';
import { ensureSmallThumbnails } from '#lib/server/images.js';
import { getPhotoByKey, regenerateVariants, type PhotoRow } from '#lib/server/photos.js';
import { keys, storage } from '#lib/server/storage/index.js';
import { queuePreview } from '#lib/server/video-preview.js';
import { contentDisposition } from '#lib/server/zip.js';
import type { RequestHandler } from './$types';

const VARIANTS = new Set(['tiny', 'small', 'thumb', 'medium', 'preview', 'original']);
const IMAGES = new Set(['tiny', 'small', 'thumb', 'medium']);

/**
 * A photo's file, once the album's access rules allow it. Local storage streams it from disk; a
 * bucket or Blob store gets a redirect to a short-lived signed URL (storage/), so the bytes never
 * pass through here. The exception is a public album's thumbnails in a Blob store on Vercel, which
 * the CDN keeps (cdn.ts).
 */
export const GET: RequestHandler = async (event) => {
	if (!VARIANTS.has(event.params.variant)) error(404, 'Not found');
	const photo = await getPhotoByKey(event.params.key);
	if (!photo) error(404, 'Not found');
	const album = await getAlbumById(photo.album_id);
	if (!album) error(404, 'Not found');

	const response = await serve(event, photo, album);
	// Keeps photos from link-only albums out of image search, as their pages are.
	if (!isIndexable(album)) response.headers.set('x-robots-tag', 'noindex');
	return response;
};

async function serve(
	event: Parameters<RequestHandler>[0],
	photo: PhotoRow,
	album: Album
): Promise<Response> {
	const { params, request, url, cookies, locals } = event;
	const variant = params.variant;
	const access = albumAccess(album, { cookies, isAdmin: locals.isAdmin });
	if (access !== 'ok') {
		// Password-protected albums still show their cover on public listings.
		const coverAllowed =
			access === 'locked' && IMAGES.has(variant) && (await effectiveCoverId(album.id)) === photo.id;
		if (!coverAllowed) error(404, 'Not found');
	}

	const store = storage();
	const shareable = album.isPublic && !album.passwordHash && !album.expiresAt;
	const cacheControl = `${shareable ? 'public' : 'private'}, max-age=31536000, immutable`;
	const original = keys.original(photo.key, photo.ext);

	if (variant === 'preview') {
		if (photo.kind !== 'video') error(404, 'Not found');
		// Like originals, never kept by shared caches.
		const response =
			photo.preview === 1
				? await store.serve(request, keys.preview(photo.key), {
						type: 'video/mp4',
						cacheControl: 'private, max-age=31536000, immutable'
					})
				: null;
		if (response) return response;
		// Gone missing: make it again, and play the original meanwhile.
		if (photo.preview === 1) queuePreview(photo.id, { force: true });
		const fallback = await store.serve(request, original, {
			type: photo.mime,
			cacheControl: 'private, no-store'
		});
		if (!fallback) error(404, 'Video is missing');
		return fallback;
	}

	if (variant === 'original') {
		const download = url.searchParams.has('download');
		if (download && request.method === 'GET' && !locals.isAdmin && !isContinuation(request)) {
			await recordPhotoDownload(album, photo, url.origin, visitOf(event));
		}
		const response = await store.serve(request, original, {
			type: photo.mime,
			// Originals are never cached by shared caches, so they stop being served as soon as
			// the album is hidden or locked.
			cacheControl: download ? 'private, no-store' : 'private, max-age=31536000, immutable',
			disposition: contentDisposition(photo.original_name, download ? 'attachment' : 'inline')
		});
		if (!response) error(404, 'Original file is missing');
		return response;
	}

	const key = keys.variant(photo.key, variant as 'tiny' | 'small' | 'thumb' | 'medium');
	const options = { type: 'image/webp', cacheControl };
	const kept = await keptImage(key, {
		id: album.id,
		isPublic: album.isPublic,
		locked: !!album.passwordHash,
		expiresAt: album.expiresAt
	});
	if (kept) return kept;
	let response = await store.serve(request, key, options);
	// From here on, only local storage: a bucket isn't asked whether a file exists on every request.
	if (!response && (variant === 'tiny' || variant === 'small')) {
		// Photos from before the smaller thumbnails existed, until the background pass reaches them.
		await ensureSmallThumbnails(photo.key, photo.width, photo.height);
		response = await store.serve(request, key, options);
	}
	if (!response) {
		// Regenerate on demand if a derivative went missing.
		if (!(await store.stat(original))) error(404, 'Image is missing');
		await regenerateVariants(photo);
		response = await store.serve(request, key, options);
	}
	if (!response) error(404, 'Not found');
	return response;
}
