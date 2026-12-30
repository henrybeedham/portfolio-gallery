import { error, fail } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/guard.js';
import { getLead, parseLead, updateLead } from '#lib/server/leads.js';
import type { Actions, PageServerLoad } from './$types';

async function requireLead(id: string) {
	const lead = /^\d{1,9}$/.test(id) ? await getLead(Number(id)) : undefined;
	if (!lead) error(404, 'Lead not found');
	return lead;
}

export const load: PageServerLoad = async ({ params, locals, depends }) => {
	requireAdmin(locals);
	depends('admin:leads');
	return { lead: await requireLead(params.id) };
};

export const actions: Actions = {
	save: async ({ request, params, locals }) => {
		requireAdmin(locals);
		const lead = await requireLead(params.id);
		const result = parseLead(Object.fromEntries(await request.formData()), lead);
		if (!result.ok) return fail(400, { error: result.error, field: result.field });
		await updateLead(lead, result.input, { byHand: true });
		return { saved: true };
	}
};
