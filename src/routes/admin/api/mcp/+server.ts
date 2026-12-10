import { error } from '@sveltejs/kit';
import { createApiToken, revokeApiToken } from '#lib/server/api-tokens.js';
import { requireAdmin } from '#lib/server/guard.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	requireAdmin(locals);
	const body = await request.json().catch(() => null);
	switch (body?.action) {
		case 'create-token': {
			const name = String(body.name ?? '')
				.trim()
				.slice(0, 100);
			return Response.json({ token: await createApiToken(name || 'MCP', 'mcp') });
		}
		case 'revoke-token':
			await revokeApiToken(Number(body.id), 'mcp');
			return Response.json({ ok: true });
		default:
			error(400, 'Unknown action');
	}
};
