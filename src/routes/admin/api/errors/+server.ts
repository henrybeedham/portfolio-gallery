import { error } from '@sveltejs/kit';
import {
	clearResolvedErrors,
	recordError,
	resolveAllErrors,
	resolveError
} from '#lib/server/errors.js';
import { requireAdmin } from '#lib/server/guard.js';
import type { RequestHandler } from './$types';

/** Settings → Errors: marking errors fixed, clearing them, and a test one. */
export const POST: RequestHandler = async ({ request, locals, url }) => {
	requireAdmin(locals);
	const body = await request.json().catch(() => null);
	switch (body?.action) {
		case 'resolve':
		case 'reopen': {
			const id = Number(body.id);
			if (!Number.isInteger(id)) error(400, 'Which error?');
			await resolveError(id, body.action === 'resolve');
			return Response.json({ ok: true });
		}
		case 'resolve-all':
			await resolveAllErrors();
			return Response.json({ ok: true });
		case 'clear-resolved':
			await clearResolvedErrors();
			return Response.json({ ok: true });
		case 'test':
			// Goes everywhere a real one would: the list, notifications and SENTRY_DSN.
			await recordError({
				source: 'server',
				error: new Error(
					`A test error, sent from Settings → Errors at ${new Date().toISOString()}`
				),
				path: url.pathname,
				method: 'POST',
				origin: url.origin
			});
			return Response.json({ ok: true });
		default:
			error(400, 'Unknown action');
	}
};
