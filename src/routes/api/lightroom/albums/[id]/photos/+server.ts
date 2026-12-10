import {
	photoSummary,
	photoToReplace,
	requireAlbumId,
	requireToken
} from '#lib/server/lightroom.js';
import {
	addPhoto,
	getPhoto,
	isFingerprint,
	replacePhoto,
	setRenderFingerprint
} from '#lib/server/photos.js';
import { receiveUpload } from '#lib/server/upload-receiver.js';
import type { RequestHandler } from './$types';

/**
 * One piece of a photo or video published from Lightroom (see upload-receiver.ts). With
 * `x-replace-photo`, a republished edit replaces that photo in place; if it has since been deleted
 * on the site, the file is added as a new photo instead. `x-render-fingerprint` records what
 * Lightroom rendered it from, so a later metadata-only change can skip rendering it
 * (`../../metadata/+server.ts`).
 */
export const POST: RequestHandler = async (event) => {
	await requireToken(event);
	const album = await requireAlbumId(event.params.id);
	const replacing = await photoToReplace(album.id, event.request.headers.get('x-replace-photo'));
	const fingerprint = event.request.headers.get('x-render-fingerprint');
	return receiveUpload(event.request, async (file, name, type) => {
		const row = replacing
			? await replacePhoto(replacing, file, name, type)
			: (await getPhoto((await addPhoto(album.id, file, name, type)).id))!;
		if (isFingerprint(fingerprint) && row.kind === 'photo')
			await setRenderFingerprint(row.id, fingerprint);
		return Response.json({ photo: await photoSummary(event.url.origin, row) });
	});
};
