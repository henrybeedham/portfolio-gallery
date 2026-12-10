import { getAlbumBySlug } from '#lib/server/albums.js';
import { albumAccess } from '#lib/server/access.js';
import { recordPhotoOpen, recordView, visitOf } from '#lib/server/analytics.js';
import type { RequestHandler } from './$types';

/**
 * Counts a view of the album, or with `{ photo }`, of one photo in the viewer. The page calls this
 * once it's actually shown, so links that preload the page on hover don't count, and sends its own
 * referrer (this request's would be the album page). Admins are never counted.
 */
export const POST: RequestHandler = async (event) => {
	const album = await getAlbumBySlug(event.params.slug);
	if (
		album &&
		!event.locals.isAdmin &&
		albumAccess(album, { cookies: event.cookies, isAdmin: false }) === 'ok'
	) {
		const body = await event.request.json().catch(() => ({}));
		const visit = visitOf(event, body ?? {});
		const photo = Number(body?.photo);
		if (Number.isInteger(photo) && photo > 0) await recordPhotoOpen(album, photo, visit);
		else await recordView(album, visit);
	}
	return new Response(null, { status: 204 });
};
