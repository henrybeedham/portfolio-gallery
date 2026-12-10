/**
 * Open CORS for the OAuth endpoints and discovery documents, which MCP clients running in a browser
 * call from their own origin. None of them use cookies, so this lets nothing else through.
 */
export const CORS_HEADERS = {
	'access-control-allow-origin': '*',
	'access-control-allow-methods': 'GET, POST, OPTIONS',
	'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version',
	'access-control-max-age': '86400'
};

export function corsJson(body: unknown, init: ResponseInit = {}) {
	return Response.json(body, { ...init, headers: { ...CORS_HEADERS, ...init.headers } });
}

export const preflight = () => new Response(null, { status: 204, headers: CORS_HEADERS });
