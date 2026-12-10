import fsp from 'node:fs/promises';
import { error } from '@sveltejs/kit';
import { isSetUp } from '#lib/server/account.js';
import { restoreBackup, saveUploadedBackup } from '#lib/server/backups.js';
import { hasSetupGrant } from '#lib/server/setup.js';
import { receivePieces } from '#lib/server/upload-receiver.js';
import type { RequestHandler } from './$types';

/**
 * Setup's other way in: restores a backup (sent in pieces, upload-receiver.ts) instead of starting
 * empty, to move a site here. With an account in it, setup is over and that account signs in; a
 * backup from the SQLite version has none, so the wizard carries on to make one.
 */
export const POST: RequestHandler = async ({ request, cookies }) => {
	// Checked before reading the body, so nobody else can make the server take an upload.
	if (isSetUp() || !hasSetupGrant(cookies)) error(403, 'Enter the setup code first.');
	const result = await receivePieces(request);
	if (result instanceof Response) return result;
	let name: string;
	try {
		name = await saveUploadedBackup(await fsp.readFile(result.file));
	} catch (problem) {
		error(400, (problem as Error).message);
	} finally {
		await fsp.rm(result.file, { force: true });
	}
	const problem = await restoreBackup(name);
	if (problem) error(400, problem);
	return Response.json({ next: isSetUp() ? '/admin/login' : '/setup?step=account' });
};
