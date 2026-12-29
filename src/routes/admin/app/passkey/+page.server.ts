import { redirect } from '@sveltejs/kit';
import { requireFeature } from '#lib/server/features.js';
import type { PageServerLoad } from './$types';

/** Adding a passkey from the iPhone app, which opens this page in a sheet. */
export const load: PageServerLoad = ({ locals, url }) => {
	requireFeature('app');
	if (!locals.isAdmin) {
		redirect(303, `/admin/login?next=${encodeURIComponent(url.pathname + url.search)}`);
	}
	return { name: (url.searchParams.get('name') ?? '').trim().slice(0, 60) || 'Passkey' };
};
