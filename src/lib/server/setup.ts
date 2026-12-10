/**
 * The first-run wizard's state (/setup). Before there's an admin account, only someone holding the
 * setup code (account.ts) can use it: entering the code sets a signed cookie that lets them create
 * the account or restore a backup. After that, the remaining steps (passkey, site, look) are for
 * the signed-in admin, and the wizard closes when they finish or skip them.
 */
import crypto from 'node:crypto';
import type { Cookies, RequestEvent } from '@sveltejs/kit';
import { isSetUp, setupCode } from './account.js';
import { sign, unsign } from './auth.js';

const COOKIE = 'gallery_setup';

function fingerprint(code: string) {
	return crypto.createHash('sha256').update(`setup:${code}`).digest('base64url').slice(0, 22);
}

/** Lets this browser carry on with setup, after it has given the right code. */
export function grantSetup(event: Pick<RequestEvent, 'cookies' | 'url'>) {
	const code = setupCode();
	if (!code) return;
	event.cookies.set(COOKIE, sign(fingerprint(code)), {
		path: '/setup',
		httpOnly: true,
		sameSite: 'strict',
		secure: event.url.protocol === 'https:',
		maxAge: 60 * 60 * 6
	});
}

/** Whether this browser gave the setup code, and setup still needs it (there's no account yet). */
export function hasSetupGrant(cookies: Cookies) {
	const code = setupCode();
	if (!code || isSetUp()) return false;
	return unsign(cookies.get(COOKIE)) === fingerprint(code);
}

export function clearSetupGrant(event: Pick<RequestEvent, 'cookies' | 'url'>) {
	event.cookies.delete(COOKIE, { path: '/setup', secure: event.url.protocol === 'https:' });
}

/** Paths that work before the site is set up: the wizard itself and what its page loads. */
const OPEN_BEFORE_SETUP =
	/^\/(?:setup(?:\/|$)|_app\/|healthz$|site\/(?:fonts|icon)\/|robots\.txt$)/;

export function openBeforeSetup(pathname: string) {
	return OPEN_BEFORE_SETUP.test(pathname);
}
