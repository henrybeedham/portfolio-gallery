import { error } from '@sveltejs/kit';
import {
	photoSummary,
	photoToReplace,
	requireAlbumId,
	requireToken
} from '#lib/server/lightroom.js';
import {
	applyCatalogMetadata,
	isFingerprint,
	matchesRender,
	type PhotoRow
} from '#lib/server/photos.js';
import type { RequestHandler } from './$types';

/** Photos per request; the plugin sends bigger publishes in batches of this size. */
const MAX_PHOTOS = 200;

const TAKEN_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;

/**
 * Before a republish, the plugin sends each photo already on the site with what it would be
 * rendered from (its render fingerprint) and its metadata from the catalogue. Where the fingerprint
 * matches the file here, nothing visual has changed: the metadata is applied and the photo is
 * listed in `updated`, so the plugin skips rendering and uploading it. The rest are published as
 * usual.
 */
export const POST: RequestHandler = async (event) => {
	await requireToken(event);
	const album = await requireAlbumId(event.params.id);
	const body = await event.request.json().catch(() => null);
	if (!body || body.action !== 'update' || !Array.isArray(body.photos))
		error(400, 'Missing photos');
	if (body.photos.length > MAX_PHOTOS) error(400, `At most ${MAX_PHOTOS} photos at a time`);

	const updated: { id: number; url: string }[] = [];
	for (const item of body.photos) {
		if (!item || typeof item !== 'object' || !isFingerprint(item.fingerprint)) continue;
		const row: PhotoRow | undefined = await photoToReplace(album.id, String(item.id));
		if (!row || !matchesRender(row, item.fingerprint)) continue;
		await applyCatalogMetadata(row, {
			caption: typeof item.caption === 'string' ? item.caption : null,
			keywords: Array.isArray(item.keywords)
				? item.keywords.filter((k: unknown): k is string => typeof k === 'string')
				: [],
			takenAt: typeof item.takenAt === 'string' && TAKEN_AT.test(item.takenAt) ? item.takenAt : null
		});
		updated.push(await photoSummary(event.url.origin, row));
	}
	return Response.json({ updated });
};
