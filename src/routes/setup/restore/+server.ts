import { error } from '@sveltejs/kit';
import { isSetUp } from '#lib/server/account.js';
import { restoreBackup, saveUploadedBackup } from '#lib/server/backups.js';
import { hasSetupGrant } from '#lib/server/setup.js';
import type { RequestHandler } from './$types';

const MAX_BYTES = 512 * 1024 * 1024;

/**
 * Setup's other way in: restores a backup (the raw file as the body) instead of starting empty, to
 * move a site here. With an account in it, setup is over and that account signs in; a backup from
 * the SQLite version has none, so the wizard carries on to make one.
 */
export const POST: RequestHandler = async ({ request, cookies }) => {
	// Checked before reading the body, so nobody else can make the server take a large upload.
	if (isSetUp() || !hasSetupGrant(cookies)) error(403, 'Enter the setup code first.');
	if (Number(request.headers.get('content-length')) > MAX_BYTES) {
		error(413, 'That file is too big to be a backup.');
	}
	const data = Buffer.from(await request.arrayBuffer());
	if (!data.length) error(400, 'Choose a backup file.');
	let name: string;
	try {
		name = await saveUploadedBackup(data);
	} catch (problem) {
		error(400, (problem as Error).message);
	}
	const problem = await restoreBackup(name);
	if (problem) error(400, problem);
	return Response.json({ next: isSetUp() ? '/admin/login' : '/setup?step=account' });
};
