import fsp from 'node:fs/promises';
import { error } from '@sveltejs/kit';
import { saveUploadedBackup } from '#lib/server/backups.js';
import { requireAdmin } from '#lib/server/guard.js';
import { receivePieces } from '#lib/server/upload-receiver.js';
import type { RequestHandler } from './$types';

/**
 * Adds a backup file to the list, sent in pieces (upload-receiver.ts): one downloaded from this
 * site or another, or a `.db` from the SQLite version of the app. Restoring it is a separate step.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	requireAdmin(locals);
	const result = await receivePieces(request);
	if (result instanceof Response) return result;
	try {
		return Response.json({ name: await saveUploadedBackup(await fsp.readFile(result.file)) });
	} catch (problem) {
		error(400, (problem as Error).message);
	} finally {
		await fsp.rm(result.file, { force: true });
	}
};
