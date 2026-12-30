import { error } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/guard.js';
import {
	deleteLead,
	getLead,
	makeJobFromLead,
	setFollowUp,
	setLeadStatus
} from '#lib/server/leads.js';
import { featureOn } from '#lib/server/settings.js';
import { LEAD_STATUSES } from '#lib/leads.js';
import { isIsoDay } from '#lib/utils.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	requireAdmin(locals);
	const body = await request.json().catch(() => null);
	const id = Number(body?.id);
	if (!Number.isInteger(id) || !(await getLead(id))) error(404, 'That lead no longer exists.');
	switch (body?.action) {
		case 'set-status':
			if (!LEAD_STATUSES.includes(body.status)) error(400, 'Unknown status');
			await setLeadStatus(id, body.status);
			return Response.json({ ok: true });
		case 'set-follow-up': {
			const day = body.day || null;
			if (day !== null && (typeof day !== 'string' || !isIsoDay(day))) {
				error(400, 'Check the date.');
			}
			await setFollowUp(id, day);
			return Response.json({ ok: true });
		}
		case 'make-job':
			if (!featureOn('jobs')) error(404, 'Jobs are turned off under Settings → Features.');
			return Response.json({ bookingId: await makeJobFromLead(id) });
		case 'delete':
			await deleteLead(id);
			return Response.json({ ok: true });
		default:
			error(400, 'Unknown action');
	}
};
