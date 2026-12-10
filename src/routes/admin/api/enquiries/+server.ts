import { error } from '@sveltejs/kit';
import {
	deleteEnquiry,
	getEnquiry,
	makeJobFromEnquiry,
	setEnquiryArchived,
	setEnquiryRead
} from '#lib/server/enquiries.js';
import { requireAdmin } from '#lib/server/guard.js';
import { featureOn } from '#lib/server/settings.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	requireAdmin(locals);
	const body = await request.json().catch(() => null);
	const id = Number(body?.id);
	if (!Number.isInteger(id) || !(await getEnquiry(id)))
		error(404, 'That enquiry no longer exists.');
	switch (body?.action) {
		case 'set-read':
			await setEnquiryRead(id, !!body.value);
			return Response.json({ ok: true });
		case 'set-archived':
			await setEnquiryArchived(id, !!body.value);
			return Response.json({ ok: true });
		case 'make-job':
			if (!featureOn('jobs')) error(404, 'Jobs are turned off under Settings → Features.');
			return Response.json({ bookingId: await makeJobFromEnquiry(id) });
		case 'delete':
			await deleteEnquiry(id);
			return Response.json({ ok: true });
		default:
			error(400, 'Unknown action');
	}
};
