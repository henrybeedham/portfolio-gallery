import { error } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/guard.js';
import { themeFileJson } from '#lib/server/themes.js';
import type { RequestHandler } from './$types';

/** Exports a theme's JSON file, to keep, share or import elsewhere. */
export const GET: RequestHandler = async ({ params, locals }) => {
	requireAdmin(locals);
	const json = await themeFileJson(params.id);
	if (json === null) error(404, 'Theme not found');
	return new Response(json, {
		headers: {
			'content-type': 'application/json; charset=utf-8',
			'content-disposition': `attachment; filename="${params.id}.json"`,
			'cache-control': 'no-store'
		}
	});
};
