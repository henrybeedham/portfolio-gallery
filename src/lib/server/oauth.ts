import { claim } from './ephemeral.js';
/**
 * OAuth 2.1 for the MCP server, as the MCP specification describes it, so any MCP client that
 * signs in through a browser can connect: Claude, ChatGPT, Codex, Cursor and so on. Clients that
 * take a header can skip this and use a token made under Apps → MCP.
 *
 * - Discovery: /.well-known/oauth-protected-resource (RFC 9728) names this site as the
 *   authorization server, and /.well-known/oauth-authorization-server (RFC 8414) lists the
 *   endpoints below.
 * - Registration (RFC 7591), /oauth/register: nothing is stored. The client id is the client's
 *   name and redirect addresses, signed, so any id this site gave out can be checked.
 * - Authorisation, /admin/oauth/authorize: you sign in (password or passkey) and allow the app.
 *   PKCE with S256 is required. The code is signed too, lives five minutes and works once.
 * - The iPhone app signs in the same way, as the one client that isn't registered: APP_CLIENT_ID.
 *   Its code becomes an 'app' token, which can do everything you can, so nothing registered here can
 *   ask for one, and codes for it only ever go to the app's own address.
 * - Token, /oauth/token: the code becomes an ordinary 'mcp' API token, named after the app, which
 *   doesn't expire and is revoked under Apps → MCP like any other.
 */
import crypto from 'node:crypto';
import { createApiToken, type TokenScope } from './api-tokens.js';
import { sign, unsign } from './auth.js';
import { featureOn } from './settings.js';

const CODE_TTL = 5 * 60 * 1000;
export const SCOPE = 'gallery';

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** A signed payload's fields, unchecked: the signature doesn't say what it was signed for. */
function decode(value: string): Record<string, unknown> | null {
	try {
		const data = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
		return data && typeof data === 'object' ? data : null;
	} catch {
		return null;
	}
}

const isString = (value: unknown) => typeof value === 'string';

/** Discovery documents, absolute to the address the client used. */
export function authorizationServerMetadata(origin: string) {
	return {
		issuer: origin,
		authorization_endpoint: `${origin}/admin/oauth/authorize`,
		token_endpoint: `${origin}/oauth/token`,
		registration_endpoint: `${origin}/oauth/register`,
		response_types_supported: ['code'],
		response_modes_supported: ['query'],
		grant_types_supported: ['authorization_code'],
		code_challenge_methods_supported: ['S256'],
		token_endpoint_auth_methods_supported: ['none'],
		scopes_supported: [SCOPE]
	};
}

export function protectedResourceMetadata(origin: string, siteTitle: string) {
	return {
		resource: `${origin}/mcp`,
		authorization_servers: [origin],
		bearer_methods_supported: ['header'],
		scopes_supported: [SCOPE],
		resource_name: siteTitle
	};
}

/* --------------------------------------------------------------- clients */

interface Client {
	/** The app's name, shown when you're asked to allow it. */
	name: string;
	redirectUris: string[];
}

/** The iPhone app (ios/), which every copy of the site knows without it registering. */
export const APP_CLIENT_ID = 'gallery-ios';
const APP_CLIENT: Client = { name: 'Gallery', redirectUris: ['portfolio-gallery://oauth'] };

/** The feature that lets a client connect, which is also the scope of the token it's given. */
export function clientKind(clientId: string): Extract<TokenScope, 'app' | 'mcp'> {
	return clientId === APP_CLIENT_ID ? 'app' : 'mcp';
}

/**
 * Redirect addresses an app may use: https anywhere, http only on this computer (apps like Claude
 * Code and Codex listen on a local port), or an app's own scheme (cursor://…). Never script or
 * data addresses.
 */
function allowedRedirect(value: string) {
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return false;
	}
	if (url.hash) return false;
	if (url.protocol === 'https:') return true;
	if (url.protocol === 'http:') return isLoopback(url.hostname);
	return (
		/^[a-z][a-z0-9+.-]*:$/.test(url.protocol) &&
		!/^(javascript|data|vbscript|file|blob):$/.test(url.protocol)
	);
}

const isLoopback = (host: string) =>
	host === 'localhost' || host === '127.0.0.1' || host === '[::1]';

export type RegisterResult =
	{ ok: true; body: Record<string, unknown> } | { ok: false; error: string };

export function registerClient(raw: unknown): RegisterResult {
	const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
	const uris = Array.isArray(body.redirect_uris)
		? body.redirect_uris.filter((u) => typeof u === 'string')
		: [];
	if (!uris.length || uris.length > 10) {
		return { ok: false, error: 'Give between one and ten redirect_uris.' };
	}
	const bad = uris.find((uri) => uri.length > 500 || !allowedRedirect(uri));
	if (bad) return { ok: false, error: `This redirect address isn’t allowed: ${bad}` };
	const method = body.token_endpoint_auth_method;
	if (method !== undefined && method !== 'none') {
		return {
			ok: false,
			error: 'Only public clients (token_endpoint_auth_method “none”) are supported.'
		};
	}
	const name =
		(typeof body.client_name === 'string' ? body.client_name : '')
			.replace(/[\u0000-\u001f]/g, '')
			.trim()
			.slice(0, 80) || 'An MCP app';
	const client: Client = { name, redirectUris: uris };
	const clientId = `mcp_${sign(encode(client))}`;
	return {
		ok: true,
		body: {
			client_id: clientId,
			client_id_issued_at: Math.floor(Date.now() / 1000),
			client_name: name,
			redirect_uris: uris,
			grant_types: ['authorization_code'],
			response_types: ['code'],
			token_endpoint_auth_method: 'none',
			scope: SCOPE
		}
	};
}

export function readClient(clientId: string | null): Client | null {
	if (clientId === APP_CLIENT_ID) return APP_CLIENT;
	if (!clientId?.startsWith('mcp_')) return null;
	const value = unsign(clientId.slice(4));
	const data = value ? decode(value) : null;
	return isClient(data) ? data : null;
}

function isClient(data: unknown): data is Client {
	const { name, redirectUris } = (data ?? {}) as Record<string, unknown>;
	return (
		isString(name) &&
		Array.isArray(redirectUris) &&
		redirectUris.length > 0 &&
		redirectUris.every(isString)
	);
}

/**
 * Whether the client registered this redirect address. For loopback addresses the port may differ
 * (RFC 8252 §7.3), since a desktop app picks a free port each time.
 */
export function matchesRedirect(client: Client, redirectUri: string) {
	if (client.redirectUris.includes(redirectUri)) return true;
	let wanted: URL;
	try {
		wanted = new URL(redirectUri);
	} catch {
		return false;
	}
	if (wanted.protocol !== 'http:' || !isLoopback(wanted.hostname)) return false;
	return client.redirectUris.some((uri) => {
		try {
			const known = new URL(uri);
			return (
				known.protocol === 'http:' &&
				known.hostname === wanted.hostname &&
				known.pathname === wanted.pathname
			);
		} catch {
			return false;
		}
	});
}

/* ----------------------------------------------------------------- codes */

interface CodePayload {
	/** Client id, redirect address and PKCE challenge, checked when it's exchanged. */
	c: string;
	r: string;
	p: string;
	/** The app's name, for the token. */
	n: string;
	/** Expiry, ms. */
	e: number;
	/** A one-off id, so it can only be used once. */
	j: string;
}

function isCode(data: unknown): data is CodePayload {
	const { c, r, p, n, j, e } = (data ?? {}) as Record<string, unknown>;
	return [c, r, p, n, j].every(isString) && Number.isFinite(e);
}

export function issueCode(
	clientId: string,
	client: Client,
	redirectUri: string,
	challenge: string,
	device = ''
) {
	const payload: CodePayload = {
		c: clientId,
		r: redirectUri,
		p: challenge,
		n: device || client.name,
		e: Date.now() + CODE_TTL,
		j: crypto.randomBytes(12).toString('base64url')
	};
	return sign(encode(payload));
}

type TokenResult =
	{ ok: true; body: Record<string, unknown> } | { ok: false; error: string; description: string };

/** Exchanges an authorisation code for an access token (an 'mcp' or 'app' API token). */
export async function exchangeCode(params: URLSearchParams): Promise<TokenResult> {
	const fail = (error: string, description: string): TokenResult => ({
		ok: false,
		error,
		description
	});
	if (params.get('grant_type') !== 'authorization_code') {
		return fail('unsupported_grant_type', 'Only authorization_code is supported.');
	}
	const value = unsign(params.get('code') ?? '');
	const code = value ? decode(value) : null;
	if (!isCode(code) || code.e < Date.now())
		return fail('invalid_grant', 'The code is wrong or has expired.');

	const kind = clientKind(code.c);
	if (!featureOn(kind)) return fail('invalid_client', 'This kind of app is turned off here.');
	const clientId = params.get('client_id');
	if (clientId && clientId !== code.c)
		return fail('invalid_grant', 'The code is for another client.');
	if ((params.get('redirect_uri') ?? code.r) !== code.r) {
		return fail('invalid_grant', 'The redirect address doesn’t match.');
	}
	const verifier = params.get('code_verifier') ?? '';
	if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) {
		return fail('invalid_request', 'A PKCE code_verifier is required.');
	}
	const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
	if (challenge !== code.p) return fail('invalid_grant', 'The code_verifier doesn’t match.');

	// Used once, by whichever request gets here first (ephemeral.ts).
	if (!(await claim(`oauth-code:${code.j}`, code.e - Date.now() + 60_000))) {
		return fail('invalid_grant', 'The code has already been used.');
	}
	const date = new Date().toLocaleDateString('en-GB', {
		day: 'numeric',
		month: 'short',
		year: 'numeric'
	});
	const token = await createApiToken(
		kind === 'app' ? code.n : `${code.n} (connected ${date})`,
		kind
	);
	return {
		ok: true,
		body: { access_token: token, token_type: 'Bearer', scope: SCOPE }
	};
}
