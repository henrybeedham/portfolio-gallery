import { requireAdmin } from '#lib/server/guard.js';
import { getLeadProfile, listLeads, profileIsEmpty } from '#lib/server/leads.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, depends }) => {
	requireAdmin(locals);
	depends('admin:leads');
	return { leads: await listLeads(), hasProfile: !profileIsEmpty(getLeadProfile()) };
};
