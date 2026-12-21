import { error } from '@sveltejs/kit';
import { getAlbumBySlug } from '#lib/server/albums.js';
import { albumAccess } from '#lib/server/access.js';
import { shareWithVisitors } from '#lib/server/cdn.js';
import { albumTags, orderedPhotoIds, PAGE_SIZE, photoItems } from '#lib/server/photos.js';
import { parseView } from '#lib/server/view.js';
import type { PhotoItem } from '#lib/types.js';
import type { RequestHandler } from './$types';

/** Paginated photo listing for "Load More", or the full id list when selecting everything. */
export const GET: RequestHandler = async (event) => {
	const { params, url, cookies, locals } = event;
	const album = await getAlbumBySlug(params.slug);
	if (!album) error(404, 'Gallery not found');
	const preview = locals.isAdmin && url.searchParams.has('preview');
	if (albumAccess(album, { cookies, isAdmin: locals.isAdmin, preview }) !== 'ok') {
		error(403, 'This gallery is not available');
	}

	const view = parseView(url, album, await albumTags(album.id));
	const share = (images: PhotoItem[]) => {
		if (album.passwordHash) return;
		shareWithVisitors(event, { expiresAt: album.expiresAt, seed: view.seed, images });
	};
	const ids = await orderedPhotoIds(album.id, view);

	if (url.searchParams.has('ids')) {
		share([]);
		return Response.json({ ids, total: ids.length });
	}

	const offset = Math.max(0, Math.floor(Number(url.searchParams.get('offset')) || 0));
	const limit = Math.min(
		200,
		Math.max(1, Math.floor(Number(url.searchParams.get('limit')) || PAGE_SIZE))
	);
	const photos = await photoItems(ids.slice(offset, offset + limit));
	share(photos);
	return Response.json(
		{ photos, total: ids.length },
		{ headers: { 'cache-control': 'private, no-store' } }
	);
};
