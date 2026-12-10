import { error } from '@sveltejs/kit';
import { fontFile } from '#lib/server/fonts.js';
import type { RequestHandler } from './$types';

/**
 * A font file for the pages' @font-face rules (fonts.ts). Bundled files never change; uploaded ones
 * are versioned with ?v=, so both can be cached for good.
 */
export const GET: RequestHandler = async ({ params }) => {
	const file = await fontFile(params.id, params.file);
	if (!file) error(404, 'Not found');
	if ('redirect' in file) {
		return new Response(null, {
			status: 301,
			headers: { location: file.redirect, 'cache-control': 'public, max-age=31536000, immutable' }
		});
	}
	return new Response(new Uint8Array(file.body), {
		headers: {
			'content-type': file.type,
			'cache-control': 'public, max-age=31536000, immutable'
		}
	});
};
