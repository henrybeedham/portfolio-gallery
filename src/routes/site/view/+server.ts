import { recordView, visitOf } from '#lib/server/analytics.js';
import type { RequestHandler } from './$types';

/** Counts a view of the homepage, posted once it's shown. Admins are never counted. */
export const POST: RequestHandler = async (event) => {
	if (!event.locals.isAdmin) {
		const body = await event.request.json().catch(() => ({}));
		await recordView(null, visitOf(event, body ?? {}));
	}
	return new Response(null, { status: 204 });
};
