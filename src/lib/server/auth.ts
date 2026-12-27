import crypto from 'node:crypto';
import type { Cookies, RequestEvent } from '@sveltejs/kit';
import { adminAccount, sessionSecret, verifyAdminCredentials } from './account.js';
import type { Album } from './albums.js';

export { hashPassword, verifyPassword } from './passwords.js';

const SESSION_COOKIE = 'gallery_session';
const SESSION_DAYS = 30;

function hmac(value: string) {
	return crypto.createHmac('sha256', sessionSecret()).update(value).digest('base64url');
}

export function safeEqual(a: string, b: string) {
	const ha = crypto.createHash('sha256').update(a).digest();
	const hb = crypto.createHash('sha256').update(b).digest();
	return crypto.timingSafeEqual(ha, hb);
}

/**
 * Signs a value. Nothing in it says what it was signed for, and visitors can get some kinds without
 * signing in (an OAuth client id, a passkey challenge), so whatever reads one back must check that
 * it has the full shape of the kind it expects.
 */
export function sign(value: string) {
	return `${value}.${hmac(value)}`;
}

export function unsign(signed: string | undefined): string | null {
	if (!signed) return null;
	const index = signed.lastIndexOf('.');
	if (index < 0) return null;
	const value = signed.slice(0, index);
	return safeEqual(hmac(value), signed.slice(index + 1)) ? value : null;
}

const ADMIN_HINT_COOKIE = 'gallery_admin';

function cookieOptions(event: Pick<RequestEvent, 'url'>) {
	return {
		path: '/',
		httpOnly: true,
		sameSite: 'lax' as const,
		secure: event.url.protocol === 'https:'
	};
}

/* -------------------------------------------------------------------- admin */

export function checkAdminCredentials(username: string, password: string): Promise<boolean> {
	return verifyAdminCredentials(username, password);
}

/**
 * Ties sessions to the current credentials: changing the username or password signs out every
 * existing session.
 */
function credentialStamp(): string | null {
	const account = adminAccount();
	if (!account) return null;
	return hmac(`admin-credentials:${account.username}:${account.passwordHash}`).slice(0, 22);
}

export function createAdminSession(event: Pick<RequestEvent, 'cookies' | 'url'>) {
	const account = adminAccount();
	if (!account) throw new Error('There’s no admin account to sign in to.');
	const expires = Date.now() + SESSION_DAYS * 864e5;
	const payload = Buffer.from(
		JSON.stringify({ u: account.username, c: credentialStamp(), e: expires })
	).toString('base64url');
	event.cookies.set(SESSION_COOKIE, sign(payload), {
		...cookieOptions(event),
		maxAge: SESSION_DAYS * 86400
	});
	// Readable by the page, for public pages served from a CDN (admin-hint.svelte.ts). Not a secret.
	event.cookies.set(ADMIN_HINT_COOKIE, '1', {
		...cookieOptions(event),
		httpOnly: false,
		maxAge: SESSION_DAYS * 86400
	});
}

export function destroyAdminSession(event: Pick<RequestEvent, 'cookies' | 'url'>) {
	event.cookies.delete(SESSION_COOKIE, cookieOptions(event));
	event.cookies.delete(ADMIN_HINT_COOKIE, { ...cookieOptions(event), httpOnly: false });
}

export function isAdminSession(cookies: Cookies): boolean {
	const payload = unsign(cookies.get(SESSION_COOKIE));
	if (!payload) return false;
	try {
		const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
		const stamp = credentialStamp();
		// Checked in full, as other kinds of value are signed with the same key.
		return (
			stamp !== null &&
			typeof data.u === 'string' &&
			data.u === adminAccount()?.username &&
			typeof data.c === 'string' &&
			safeEqual(data.c, stamp) &&
			Number.isFinite(data.e) &&
			data.e > Date.now()
		);
	} catch {
		return false;
	}
}

/* ---------------------------------------------------------- album passwords */

/** Changing the album password changes the fingerprint, which invalidates earlier unlocks. */
function fingerprint(album: Pick<Album, 'id' | 'passwordHash'>) {
	return crypto
		.createHash('sha256')
		.update(`${album.id}:${album.passwordHash ?? ''}`)
		.digest('base64url')
		.slice(0, 16);
}

function unlockCookie(albumId: number) {
	return `gallery_album_${albumId}`;
}

export function unlockAlbum(
	event: Pick<RequestEvent, 'cookies' | 'url'>,
	album: Pick<Album, 'id' | 'passwordHash'>
) {
	// A session cookie: the gallery stays unlocked until the browser session ends.
	event.cookies.set(unlockCookie(album.id), sign(fingerprint(album)), cookieOptions(event));
}

export function isAlbumUnlocked(cookies: Cookies, album: Pick<Album, 'id' | 'passwordHash'>) {
	if (!album.passwordHash) return true;
	return unsign(cookies.get(unlockCookie(album.id))) === fingerprint(album);
}
