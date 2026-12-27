import { recordError } from '#lib/server/errors.js';
import { clientIp, rateLimit } from '#lib/server/ratelimit.js';
import type { RequestHandler } from './$types';

const text = (value: unknown, max: number) =>
	typeof value === 'string' ? value.slice(0, max) : '';

/** An error in a visitor's browser (hooks.client.ts). Kept under Settings → Errors. */
export const POST: RequestHandler = async (event) => {
	// Per address, so one broken browser can't fill the list (or the notifications).
	if (!(await rateLimit(`browser-error:${clientIp(event)}`, 20, 10 * 60 * 1000))) {
		return new Response(null, { status: 429 });
	}
	const body = await event.request.json().catch(() => null);
	const message = text(body?.message, 2000);
	if (!message) return new Response(null, { status: 400 });
	// And from everyone together, for made-up reports sent from many addresses.
	if (!(await rateLimit('browser-error-all', 200, 60 * 60 * 1000))) {
		return new Response(null, { status: 429 });
	}
	await recordError({
		source: 'browser',
		name: text(body?.name, 120) || 'Error',
		message,
		stack: text(body?.stack, 8000),
		path: text(body?.path, 500),
		userAgent: event.request.headers.get('user-agent') ?? '',
		origin: event.url.origin
	});
	return new Response(null, { status: 204 });
};
