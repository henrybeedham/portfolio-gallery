import { error } from '@sveltejs/kit';
import { verifyApiToken } from '#lib/server/api-tokens.js';
import { handleMcp } from '#lib/server/mcp.js';
import { clientIp, rateLimit } from '#lib/server/ratelimit.js';
import type { RequestHandler } from './$types';

/** A 401 that tells MCP clients where to sign in (RFC 9728). */
function unauthorised(origin: string, message: string) {
	return new Response(JSON.stringify({ error: 'invalid_token', error_description: message }), {
		status: 401,
		headers: {
			'content-type': 'application/json',
			'www-authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="gallery"`
		}
	});
}

/** The MCP server's endpoint (mcp.ts): JSON-RPC over POST, with a bearer token. */
export const POST: RequestHandler = async (event) => {
	const { request, url } = event;
	const header = request.headers.get('authorization') ?? '';
	const token = /^Bearer\s+(\S+)$/i.exec(header)?.[1] ?? '';
	if (!token || !(await verifyApiToken(token, 'mcp'))) {
		if (token && !(await rateLimit(`api-token:${clientIp(event)}`, 20, 10 * 60 * 1000))) {
			error(429, 'Too many failed attempts. Try again in a few minutes.');
		}
		return unauthorised(
			url.origin,
			token
				? 'The token is wrong or has been revoked.'
				: 'Sign in, or send a token made under Apps → MCP.'
		);
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return Response.json(
			{ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } },
			{ status: 400 }
		);
	}
	const reply = await handleMcp(body, { origin: url.origin });
	if (reply === null) return new Response(null, { status: 202 });
	return Response.json(reply);
};

/** No server-sent stream and no sessions: there's nothing for the server to push. */
const notAllowed: RequestHandler = () =>
	new Response('Use POST.', { status: 405, headers: { allow: 'POST' } });

export const GET = notAllowed;
export const DELETE = notAllowed;
