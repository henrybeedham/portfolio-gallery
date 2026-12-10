import { error } from '@sveltejs/kit';
import { keys, storage } from '#lib/server/storage/index.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, request }) => {
	if (params.size !== 'large' && params.size !== 'small') error(404, 'Not found');
	const response = await storage().serve(request, keys.hero(params.size), {
		type: 'image/webp',
		cacheControl: 'public, max-age=31536000, immutable'
	});
	if (!response) error(404, 'Not found');
	return response;
};
