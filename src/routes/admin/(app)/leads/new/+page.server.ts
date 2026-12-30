import { fail, redirect } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/guard.js';
import { createLead, EMPTY_LEAD, parseLead } from '#lib/server/leads.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	requireAdmin(locals);
	return { initial: EMPTY_LEAD };
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		requireAdmin(locals);
		const result = parseLead(Object.fromEntries(await request.formData()));
		if (!result.ok) return fail(400, { error: result.error, field: result.field });
		redirect(303, `/admin/leads/${await createLead(result.input, { byHand: true })}`);
	}
};
