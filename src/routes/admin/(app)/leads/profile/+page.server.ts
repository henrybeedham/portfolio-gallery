import { requireAdmin } from '#lib/server/guard.js';
import { getLeadProfile, saveLeadProfile } from '#lib/server/leads.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	requireAdmin(locals);
	return { profile: getLeadProfile() };
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		requireAdmin(locals);
		await saveLeadProfile(Object.fromEntries(await request.formData()), { byHand: true });
		return { saved: true };
	}
};
