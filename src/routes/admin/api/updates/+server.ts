import { error } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/guard.js';
import {
	applyUpdate,
	connect,
	disconnect,
	UpdateError,
	updateStatus
} from '#lib/server/updates.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	requireAdmin(locals);
	const body = await request.json().catch(() => null);
	switch (body?.action) {
		case 'connect': {
			const problem = await connect(typeof body.token === 'string' ? body.token : '');
			if (problem) error(400, problem);
			return Response.json({ status: await updateStatus(true) });
		}
		case 'disconnect':
			await disconnect();
			return Response.json({ ok: true });
		case 'check':
			return Response.json({ status: await updateStatus(true) });
		case 'update':
			try {
				return Response.json({ commit: await applyUpdate(), status: await updateStatus(true) });
			} catch (problem) {
				if (problem instanceof UpdateError) error(400, problem.message);
				throw problem;
			}
		default:
			error(400, 'Unknown action');
	}
};
