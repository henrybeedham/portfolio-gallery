import { everythingResponse } from '#lib/server/backups.js';
import { requireAdmin } from '#lib/server/guard.js';
import type { RequestHandler } from './$types';

/** The database, original photos and videos, and hero image as one streamed ZIP (themes and fonts are in the database). */
export const GET: RequestHandler = ({ request, locals }) => {
	requireAdmin(locals);
	return everythingResponse(request);
};
