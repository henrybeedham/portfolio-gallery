import { audience } from '#lib/server/audience.js';
import { requireAdmin } from '#lib/server/guard.js';
import { jobInsights } from '#lib/server/job-insights.js';
import { customRange, insights, PRESETS, rangeFor, type Preset } from '#lib/server/insights.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	requireAdmin(locals);
	// ?from=YYYY-MM-DD&to=YYYY-MM-DD for a custom range, otherwise ?period=<preset>.
	const from = url.searchParams.get('from');
	const to = url.searchParams.get('to');
	const requested = url.searchParams.get('period') as Preset;
	const range =
		(from && to ? customRange(from, to) : null) ??
		(await rangeFor(PRESETS.includes(requested) ? requested : 'academic'));
	const [money, visitors, business, presets] = await Promise.all([
		insights(range),
		audience(range),
		jobInsights(range),
		Promise.all(PRESETS.map(async (id) => ({ id, label: (await rangeFor(id)).label })))
	]);
	return { insights: money, audience: visitors, business, presets };
};
