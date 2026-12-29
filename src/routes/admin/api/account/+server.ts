import { error } from '@sveltejs/kit';
import {
	adminAccount,
	checkCredentials,
	updateAdminAccount,
	verifyAdminCredentials
} from '#lib/server/account.js';
import { revokeAppTokens } from '#lib/server/api-tokens.js';
import { createAdminSession } from '#lib/server/auth.js';
import { requireAdmin } from '#lib/server/guard.js';
import { clientIp, rateLimit } from '#lib/server/ratelimit.js';
import type { RequestHandler } from './$types';

/**
 * Changes the admin username and password (Settings → Sign-in). Every other session is signed
 * out, and so is every iPhone app; this browser (or app) stays signed in.
 */
export const POST: RequestHandler = async (event) => {
	const { request, locals } = event;
	requireAdmin(locals);
	if (!(await rateLimit(`account:${clientIp(event)}`, 8, 15 * 60 * 1000))) {
		error(429, 'Too many attempts. Wait a few minutes and try again.');
	}
	const body = await request.json().catch(() => null);
	if (body?.action !== 'change') error(400, 'Unknown action');
	const current = String(body.current ?? '');
	const username = String(body.username ?? '').trim();
	const password = String(body.password ?? '');
	const account = adminAccount();
	if (!account || !(await verifyAdminCredentials(account.username, current))) {
		error(400, 'Your current password isn’t right.');
	}
	const problem = checkCredentials(username, password);
	if (problem) error(400, problem);
	await updateAdminAccount(username, password);
	await revokeAppTokens(locals.appToken);
	if (!locals.appToken) createAdminSession(event);
	return Response.json({ ok: true, username });
};
