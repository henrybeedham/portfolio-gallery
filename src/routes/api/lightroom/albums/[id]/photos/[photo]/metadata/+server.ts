import { error } from '@sveltejs/kit';
import { isMetadataSegments } from '#lib/server/jpeg.js';
import {
	photoSummary,
	photoToReplace,
	requireAlbumId,
	requireToken
} from '#lib/server/lightroom.js';
import { isFingerprint, setRenderFingerprint, updateEmbeddedMetadata } from '#lib/server/photos.js';
import type { RequestHandler } from './$types';

/**
 * A republish where only the metadata changed (keywords, caption, …). The body is the rendered
 * JPEG's metadata segments and `x-image-hash` identifies its image data (jpeg.ts). If that matches
 * the photo here, its metadata is swapped in and the photo kept. Otherwise this answers 409 and
 * the plugin uploads the whole file as usual, which it also does after any other error. As with
 * an upload, `x-render-fingerprint` records what Lightroom rendered it from.
 */
export const POST: RequestHandler = async (event) => {
	await requireToken(event);
	const album = await requireAlbumId(event.params.id);
	const row = await photoToReplace(album.id, event.params.photo);
	if (!row) error(404, 'Photo not found');
	const hash = event.request.headers.get('x-image-hash') ?? '';
	if (!/^[0-9a-f]{32}$/i.test(hash)) error(400, 'Missing image hash');
	const metadata = Buffer.from(await event.request.arrayBuffer());
	if (!isMetadataSegments(metadata)) error(400, 'Not JPEG metadata');

	const updated = await updateEmbeddedMetadata(row, metadata, hash);
	if (!updated) {
		return Response.json(
			{ message: 'The image has changed, so it needs uploading.' },
			{ status: 409 }
		);
	}
	const fingerprint = event.request.headers.get('x-render-fingerprint');
	if (isFingerprint(fingerprint)) await setRenderFingerprint(updated.id, fingerprint);
	return Response.json({ photo: await photoSummary(event.url.origin, updated) });
};
