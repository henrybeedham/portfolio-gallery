import { error, type RequestEvent } from '@sveltejs/kit';
import { siteCard } from '#lib/server/app-site.js';
import { clientIp, rateLimit } from '#lib/server/ratelimit.js';
import { featureOn } from '#lib/server/settings.js';
import { withEvent } from '../adapt.js';
import { findRoute } from '../routes.js';

/**
 * The iPhone app's API (ios/). Everything but the site's name needs the app's token, which the hook
 * has checked (app-auth.ts); a session cookie doesn't count here.
 */
async function respond(event: RequestEvent) {
	const path = event.params.path ?? '';
	if (path === '' && event.request.method === 'GET') {
		return Response.json(siteCard(), { headers: { 'cache-control': 'no-store' } });
	}
	if (!event.locals.appToken) {
		if (
			event.request.headers.has('authorization') &&
			!(await rateLimit(`app-token:${clientIp(event)}`, 30, 10 * 60 * 1000))
		) {
			error(429, 'Too many failed attempts. Try again in a few minutes.');
		}
		error(401, 'This device has been signed out. Sign in again.');
	}
	const found = findRoute(event.request.method, path);
	if (!found) error(404, 'Not found');
	const { route, params } = found;
	if (route.feature && !featureOn(route.feature)) {
		error(404, 'This part of the site is turned off under Settings → Features.');
	}
	const response = await route.handler(withEvent(event, { params }));
	if (!response.headers.has('cache-control')) response.headers.set('cache-control', 'no-store');
	return response;
}

export const GET = respond;
export const POST = respond;
export const PUT = respond;
export const DELETE = respond;
