import { error } from '@sveltejs/kit';
import { saveUploadedBackup } from '#lib/server/backups.js';
import { requireAdmin } from '#lib/server/guard.js';
import type { RequestHandler } from './$types';

/** The largest backup file accepted (the database alone; photos are never in backups). */
const MAX_BYTES = 512 * 1024 * 1024;

/**
 * Adds a backup file to the list (the raw file as the body): one downloaded from this site or
 * another, or a `.db` from the SQLite version of the app. Restoring it is a separate step.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	requireAdmin(locals);
	const length = Number(request.headers.get('content-length'));
	if (length > MAX_BYTES) error(413, 'That file is too big to be a backup.');
	const data = Buffer.from(await request.arrayBuffer());
	if (!data.length) error(400, 'Choose a backup file.');
	try {
		return Response.json({ name: await saveUploadedBackup(data) });
	} catch (problem) {
		error(400, (problem as Error).message);
	}
};
