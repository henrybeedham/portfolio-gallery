import { listEnquiries } from '#lib/server/enquiries.js';
import { requireAdmin } from '#lib/server/guard.js';
import { getSettings } from '#lib/server/settings.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, depends }) => {
	requireAdmin(locals);
	depends('admin:enquiries');
	return { enquiries: await listEnquiries(), formOn: getSettings().enquiryForm };
};
