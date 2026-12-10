import { error } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/guard.js';
import { getJob } from '#lib/server/jobs.js';
// Every kind of job, so a server instance that only answers polls can carry one on (jobs.ts).
import '#lib/server/maintenance.js';
import '#lib/server/storage/move.js';
import type { RequestHandler } from './$types';

/** A job's progress. On serverless hosting, asking also moves it along. */
export const GET: RequestHandler = async ({ params, locals }) => {
	requireAdmin(locals);
	const job = await getJob(params.id);
	if (!job) error(404, 'Job not found');
	return Response.json({ job }, { headers: { 'cache-control': 'no-store' } });
};
