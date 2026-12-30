import { redirect } from '@sveltejs/kit';
import { NAV_COOKIE } from '#lib/components/admin/nav.js';
import { unreadEnquiryCount } from '#lib/server/enquiries.js';
import { followUpCount } from '#lib/server/leads.js';
import { openErrorCount } from '#lib/server/errors.js';
import { featureOn } from '#lib/server/settings.js';
import { lastUpdateStatus, updatesOffered } from '#lib/server/updates.js';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, url, depends, cookies }) => {
	if (!locals.isAdmin) {
		redirect(303, `/admin/login?next=${encodeURIComponent(url.pathname + url.search)}`);
	}
	depends('admin:enquiries');
	depends('admin:leads');
	depends('admin:updates');
	depends('admin:errors');
	depends('admin:features');
	const [unreadEnquiries, followUps, update, errors] = await Promise.all([
		featureOn('enquiries') ? unreadEnquiryCount() : 0,
		featureOn('leads') ? followUpCount() : 0,
		lastUpdateStatus(),
		openErrorCount()
	]);
	// The sidebar sections the owner left open, so the page arrives drawn that way.
	const nav = cookies.get(NAV_COOKIE);
	return {
		unreadEnquiries,
		followUps,
		openErrors: errors,
		// Published Docker images and copies of the repository (Vercel's Deploy button) have Updates.
		updates: updatesOffered()
			? { available: update?.state === 'available' || update?.state === 'pull' }
			: null,
		navOpen: nav === undefined ? null : nav.split(',').filter(Boolean)
	};
};
