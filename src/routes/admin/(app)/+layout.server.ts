import { redirect } from '@sveltejs/kit';
import { NAV_COOKIE } from '#lib/components/admin/nav.js';
import { unreadEnquiryCount } from '#lib/server/enquiries.js';
import { openErrorCount } from '#lib/server/errors.js';
import { featureOn } from '#lib/server/settings.js';
import { lastUpdateStatus } from '#lib/server/updates.js';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, url, depends, cookies }) => {
	if (!locals.isAdmin) {
		redirect(303, `/admin/login?next=${encodeURIComponent(url.pathname + url.search)}`);
	}
	depends('admin:enquiries');
	depends('admin:updates');
	depends('admin:errors');
	depends('admin:features');
	const [unreadEnquiries, update, errors] = await Promise.all([
		featureOn('enquiries') ? unreadEnquiryCount() : 0,
		lastUpdateStatus(),
		openErrorCount()
	]);
	// The sidebar sections the owner left open, so the page arrives drawn that way.
	const nav = cookies.get(NAV_COOKIE);
	return {
		unreadEnquiries,
		openErrors: errors,
		// Only sites deployed from a copy of the repository (Vercel's Deploy button) have Updates.
		updates:
			update && update.state !== 'upstream' ? { available: update.state === 'available' } : null,
		navOpen: nav === undefined ? null : nav.split(',').filter(Boolean)
	};
};
