import { corsJson, preflight } from '#lib/server/cors.js';
import { registerClient } from '#lib/server/oauth.js';
import { clientIp, rateLimit } from '#lib/server/ratelimit.js';
import type { RequestHandler } from './$types';

/** Dynamic client registration (RFC 7591) for MCP apps. Nothing is stored (oauth.ts). */
export const POST: RequestHandler = async (event) => {
	if (!(await rateLimit(`oauth-register:${clientIp(event)}`, 30, 60 * 60 * 1000))) {
		return corsJson({ error: 'slow_down' }, { status: 429 });
	}
	const result = registerClient(await event.request.json().catch(() => null));
	if (!result.ok) {
		return corsJson(
			{ error: 'invalid_client_metadata', error_description: result.error },
			{ status: 400 }
		);
	}
	return corsJson(result.body, { status: 201 });
};

export const OPTIONS = preflight;
