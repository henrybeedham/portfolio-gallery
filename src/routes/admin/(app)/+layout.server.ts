import { redirect } from '@sveltejs/kit';
import { unreadEnquiryCount } from '#lib/server/enquiries.js';
import { lastUpdateStatus } from '#lib/server/updates.js';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, url, depends }) => {
	if (!locals.isAdmin) {
		redirect(303, `/admin/login?next=${encodeURIComponent(url.pathname + url.search)}`);
	}
	depends('admin:enquiries');
	depends('admin:updates');
	const [unreadEnquiries, update] = await Promise.all([unreadEnquiryCount(), lastUpdateStatus()]);
	// Only sites deployed from a copy of the repository (Vercel's Deploy button) have Updates.
	return {
		unreadEnquiries,
		updates:
			update && update.state !== 'upstream' ? { available: update.state === 'available' } : null
	};
};
