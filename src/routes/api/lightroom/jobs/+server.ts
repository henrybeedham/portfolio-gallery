import { jobList, requireToken } from '#lib/server/lightroom.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	await requireToken(event);
	return Response.json({ jobs: await jobList() });
};
