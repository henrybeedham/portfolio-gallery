import { corsJson, preflight } from '#lib/server/cors.js';
import { exchangeCode } from '#lib/server/oauth.js';
import { clientIp, rateLimit } from '#lib/server/ratelimit.js';
import type { RequestHandler } from './$types';

/** The OAuth token endpoint: an authorisation code (with its PKCE verifier) for an access token. */
export const POST: RequestHandler = async (event) => {
	if (!(await rateLimit(`oauth-token:${clientIp(event)}`, 30, 10 * 60 * 1000))) {
		return corsJson({ error: 'slow_down' }, { status: 429 });
	}
	const type = event.request.headers.get('content-type') ?? '';
	let params: URLSearchParams;
	if (type.includes('application/json')) {
		const body = (await event.request.json().catch(() => ({}))) as Record<string, unknown>;
		params = new URLSearchParams(
			Object.entries(body ?? {}).map(([key, value]) => [key, String(value)])
		);
	} else {
		params = new URLSearchParams(await event.request.text());
	}
	const result = await exchangeCode(params);
	const headers = { 'cache-control': 'no-store' };
	if (!result.ok) {
		return corsJson(
			{ error: result.error, error_description: result.description },
			{ status: 400, headers }
		);
	}
	return corsJson(result.body, { headers });
};

export const OPTIONS = preflight;
