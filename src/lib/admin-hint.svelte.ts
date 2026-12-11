/**
 * Whether this browser is signed in to the admin, as far as public pages need to know: to show the
 * Dashboard and Edit links. On Vercel, public pages can come from its CDN (cdn.ts), the same copy
 * for everyone, so they can't say so themselves. Sign-in sets a readable `gallery_admin` cookie
 * beside the session (auth.ts); it's only a hint, since every admin page and API checks the session.
 */
let hinted = $state(false);

export const adminHint = {
	get value() {
		return hinted;
	}
};

/** Read once the page has mounted, so the server's HTML and the first render match. */
export function readAdminHint() {
	hinted = document.cookie.split('; ').includes('gallery_admin=1');
}
