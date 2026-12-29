/**
 * Signing in the iPhone and iPad app (ios/). It carries an 'app' API token, made when you allowed it
 * in the browser (oauth.ts), and with it is signed in as you are: `locals.isAdmin` is true for its
 * own API and for photos. It isn't for any other address, and that API ignores cookies, so another
 * site can't act through a browser that happens to be signed in.
 */
import type { RequestEvent } from '@sveltejs/kit';
import { verifyAppToken } from './api-tokens.js';
import { featureOn } from './settings.js';

/** The app's own API (src/routes/api/app). */
export const isAppRequest = (path: string) => /^\/api\/app(?:\/|$)/.test(path);

/** The id of the app token a request came with, where one may be used, or null. */
export async function appTokenFor(
	event: Pick<RequestEvent, 'request' | 'url'>
): Promise<number | null> {
	const path = event.url.pathname;
	if (!isAppRequest(path) && !path.startsWith('/media/')) return null;
	const header = event.request.headers.get('authorization');
	const token = header && /^Bearer\s+(\S+)$/i.exec(header)?.[1];
	return token && featureOn('app') ? verifyAppToken(token) : null;
}
