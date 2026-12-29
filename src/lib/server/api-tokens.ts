/**
 * Tokens for apps that talk to the site on your behalf, such as the Lightroom plugin. A token is
 * shown once when it's made; only its SHA-256 hash is stored. A 'full' token has the same power as
 * being signed in; an 'mcp' token can use the MCP server (mcp.ts), made by hand or by an app
 * connecting through OAuth (oauth.ts); a 'widget' token can only read the widget summary; an 'app'
 * token belongs to an iPhone or iPad signed in to the app (app-auth.ts), and works only for its API.
 * Revoke any you no longer use.
 */
import crypto from 'node:crypto';
import { all, get, run } from './db.js';

export type TokenScope = 'full' | 'widget' | 'mcp' | 'app';

interface ApiToken {
	id: number;
	name: string;
	createdAt: string;
	lastUsedAt: string | null;
}

const PREFIX = 'gal_';

const hash = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

export async function listApiTokens(scope: TokenScope): Promise<ApiToken[]> {
	return (
		await all<{ id: number; name: string; created_at: string; last_used_at: string | null }>(
			`SELECT id, name, created_at, last_used_at FROM api_tokens WHERE scope = ?
		 ORDER BY created_at DESC, id DESC`,
			scope
		)
	).map((row) => ({
		id: row.id,
		name: row.name,
		createdAt: row.created_at,
		lastUsedAt: row.last_used_at
	}));
}

/** Makes a token and returns it in full. This is the only time it can be seen. */
export async function createApiToken(name: string, scope: TokenScope): Promise<string> {
	const token = PREFIX + crypto.randomBytes(32).toString('base64url');
	await run(
		'INSERT INTO api_tokens (name, token_hash, scope) VALUES (?, ?, ?)',
		name,
		hash(token),
		scope
	);
	return token;
}

export async function revokeApiToken(id: number, scope: TokenScope) {
	await run('DELETE FROM api_tokens WHERE id = ? AND scope = ?', id, scope);
}

/** Signs out every device using the app, except the one whose token is `keep`. */
export async function revokeAppTokens(keep = 0) {
	await run(`DELETE FROM api_tokens WHERE scope = 'app' AND id != ?`, keep);
}

/** How often an app token's last use is written down; the app makes many requests a minute. */
const NOTE_USE_MS = 60_000;

/** The id of an iPhone app's token, or null. Other kinds of token don't work for the app's API. */
export async function verifyAppToken(token: string): Promise<number | null> {
	if (!token.startsWith(PREFIX) || token.length > 200) return null;
	const row = await get<{ id: number; last_used_at: string | null }>(
		`SELECT id, last_used_at FROM api_tokens WHERE token_hash = ? AND scope = 'app'`,
		hash(token)
	);
	if (!row) return null;
	if (!row.last_used_at || Date.now() - Date.parse(row.last_used_at) > NOTE_USE_MS) {
		await run('UPDATE api_tokens SET last_used_at = iso_now() WHERE id = ?', row.id);
	}
	return row.id;
}

/**
 * The token's id if it's valid and allowed `scope`, noting when it was used. A full token can do
 * anything the others can.
 */
export async function verifyApiToken(token: string, scope: TokenScope): Promise<number | null> {
	if (!token.startsWith(PREFIX) || token.length > 200) return null;
	const row = await get<{ id: number; scope: string }>(
		'SELECT id, scope FROM api_tokens WHERE token_hash = ?',
		hash(token)
	);
	if (!row || (scope !== 'widget' && row.scope !== 'full' && row.scope !== scope)) return null;
	await run('UPDATE api_tokens SET last_used_at = iso_now() WHERE id = ?', row.id);
	return row.id;
}
