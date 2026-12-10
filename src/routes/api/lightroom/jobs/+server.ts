import { jobList, requireToken } from '#lib/server/lightroom.js';
import { featureOn } from '#lib/server/settings.js';
import type { RequestHandler } from './$types';

/** Jobs to link a new album to. With Jobs off (Settings → Features), none, and the plugin hides it. */
export const GET: RequestHandler = async (event) => {
	await requireToken(event);
	const enabled = featureOn('jobs');
	return Response.json({ jobs: enabled ? await jobList() : [], enabled });
};
