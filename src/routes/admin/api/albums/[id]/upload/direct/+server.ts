import { error } from '@sveltejs/kit';
import { requireAdmin, requireAlbum } from '#lib/server/guard.js';
import { getSection } from '#lib/server/sections.js';
import {
	finishDirectUpload,
	isUploadKey,
	uploadPlan,
	videoHint
} from '#lib/server/upload-direct.js';
import type { RequestHandler } from './$types';

/**
 * `start` says how to send a file (in pieces to `../`, or straight to the storage); `finish` takes
 * in a file sent straight to the storage. See upload-direct.ts.
 */
export const POST: RequestHandler = async ({ request, params, locals }) => {
	requireAdmin(locals);
	const album = await requireAlbum(params.id);
	const body = await request.json().catch(() => null);
	const name = String(body?.name ?? 'photo')
		.replace(/[/\\]/g, '_')
		.slice(0, 255);
	switch (body?.action) {
		case 'start':
			return Response.json(await uploadPlan(name, String(body.type ?? ''), Number(body.size) || 0));
		case 'finish': {
			if (!isUploadKey(body.key)) error(400, 'Invalid upload');
			const sectionId = body.sectionId == null ? null : Number(body.sectionId);
			if (sectionId !== null && !(await getSection(album.id, sectionId))) {
				error(404, 'That section no longer exists. Choose another and upload again.');
			}
			const photo = await finishDirectUpload({
				key: body.key,
				name,
				albumId: album.id,
				sectionId,
				video: videoHint(body.video)
			});
			return Response.json({ photo });
		}
		default:
			error(400, 'Unknown action');
	}
};
