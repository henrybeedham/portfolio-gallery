import { error } from '@sveltejs/kit';
import { revokeApiToken } from '#lib/server/api-tokens.js';
import { requireAdmin } from '#lib/server/guard.js';
import type { RequestHandler } from './$types';

/** Signs a device out of the iPhone app (Apps → iPhone App). */
export const POST: RequestHandler = async ({ request, locals }) => {
	requireAdmin(locals);
	const body = await request.json().catch(() => null);
	if (body?.action !== 'revoke') error(400, 'Unknown action');
	await revokeApiToken(Number(body.id), 'app');
	return Response.json({ ok: true });
};
