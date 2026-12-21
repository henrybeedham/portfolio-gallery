import { error } from '@sveltejs/kit';
import { keptImage } from '#lib/server/cdn.js';
import { keys, storage } from '#lib/server/storage/index.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, request }) => {
	if (params.size !== 'large' && params.size !== 'small') error(404, 'Not found');
	const kept = await keptImage(keys.hero(params.size));
	if (kept) return kept;
	const response = await storage().serve(request, keys.hero(params.size), {
		type: 'image/webp',
		cacheControl: 'public, max-age=31536000, immutable'
	});
	if (!response) error(404, 'Not found');
	// From a bucket or Blob store, it's a redirect to a signed URL. The image is public and its URL
	// versioned (?v=), so a CDN may answer with the redirect for as long as a browser may keep it.
	const maxAge = /max-age=(\d+)/.exec(response.headers.get('cache-control') ?? '')?.[1];
	if (response.status === 302 && maxAge) {
		response.headers.set('cdn-cache-control', `public, max-age=${maxAge}`);
	}
	return response;
};
