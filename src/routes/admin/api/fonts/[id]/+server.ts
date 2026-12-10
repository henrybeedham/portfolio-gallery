import { error } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/guard.js';
import {
	DEFAULT_BODY_FONT,
	DEFAULT_HEADING_FONT,
	deleteFont,
	setFontCategory
} from '#lib/server/fonts.js';
import { getSettings, updateSettings } from '#lib/server/settings.js';
import type { RequestHandler } from './$types';

/** Changes an uploaded font's category (serif or sans), which picks its fallback fonts. */
export const POST: RequestHandler = async ({ params, request, locals }) => {
	requireAdmin(locals);
	const body = await request.json().catch(() => null);
	const category = body?.category === 'serif' ? 'serif' : 'sans';
	if (!(await setFontCategory(params.id, category))) error(404, 'Font not found');
	return Response.json({ ok: true });
};

/** Deletes an uploaded font. Where it was in use, the default font comes back. */
export const DELETE: RequestHandler = async ({ params, locals }) => {
	requireAdmin(locals);
	if (!(await deleteFont(params.id))) error(404, 'Font not found');
	const settings = getSettings();
	const patch: { headingFont?: string; bodyFont?: string } = {};
	if (settings.headingFont === params.id) patch.headingFont = DEFAULT_HEADING_FONT;
	if (settings.bodyFont === params.id) patch.bodyFont = DEFAULT_BODY_FONT;
	if (Object.keys(patch).length) await updateSettings(patch);
	return Response.json({ ok: true });
};
