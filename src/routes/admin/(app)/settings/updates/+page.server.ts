import { error } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/guard.js';
import { imageCommit, updateStatus } from '#lib/server/updates.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, depends }) => {
	requireAdmin(locals);
	depends('admin:updates');
	const status = await updateStatus();
	if (!status) error(404, 'Not found');
	// A published Docker image updates by pulling; a copy of the repository through GitHub.
	return { status, image: imageCommit() !== null };
};
