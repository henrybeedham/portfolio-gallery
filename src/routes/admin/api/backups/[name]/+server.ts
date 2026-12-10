import { error } from '@sveltejs/kit';
import { backupKey } from '#lib/server/backups.js';
import { requireAdmin } from '#lib/server/guard.js';
import { storage } from '#lib/server/storage/index.js';
import { contentDisposition } from '#lib/server/zip.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, request, locals }) => {
	requireAdmin(locals);
	const key = backupKey(params.name);
	if (!key || !(await storage().stat(key))) error(404, 'Backup not found');
	const response = await storage().serve(request, key, {
		type: params.name.endsWith('.db') ? 'application/vnd.sqlite3' : 'application/gzip',
		cacheControl: 'private, no-store',
		disposition: contentDisposition(params.name)
	});
	if (!response) error(404, 'Backup not found');
	return response;
};
