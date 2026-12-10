import { featuresFromForm } from '#lib/features.js';
import { requireAdmin } from '#lib/server/guard.js';
import { getSettings, updateSettings } from '#lib/server/settings.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	requireAdmin(locals);
	return { features: getSettings().features };
};

export const actions: Actions = {
	save: async ({ request, locals }) => {
		requireAdmin(locals);
		await updateSettings({ features: featuresFromForm(await request.formData()) });
		return { saved: true };
	}
};
