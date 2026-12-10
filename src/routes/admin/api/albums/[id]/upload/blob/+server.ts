import { error } from '@sveltejs/kit';
import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import { requireAdmin } from '#lib/server/guard.js';
import { blobToken } from '#lib/server/storage/blob.js';
import { storageConfig } from '#lib/server/storage/index.js';
import { isUploadKey } from '#lib/server/upload-direct.js';
import type { RequestHandler } from './$types';

/**
 * Vercel Blob's client upload asks here for a token to send one file straight to the store, at the
 * key `start` handed out (../direct). The page then calls `finish` itself, so no callback from
 * Vercel is needed.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	requireAdmin(locals);
	const config = storageConfig();
	if (config?.kind !== 'blob') error(400, 'Photos aren’t kept in Vercel Blob.');
	const body = (await request.json().catch(() => null)) as HandleUploadBody | null;
	if (!body) error(400, 'Invalid upload');
	const result = await handleUpload({
		body,
		request,
		token: blobToken(config),
		onBeforeGenerateToken: async (pathname) => {
			if (!isUploadKey(pathname)) throw new Error('Invalid upload');
			return {
				allowedContentTypes: ['image/*', 'video/*', 'application/octet-stream'],
				addRandomSuffix: false,
				allowOverwrite: true,
				maximumSizeInBytes: 5 * 1024 * 1024 * 1024
			};
		}
	});
	return Response.json(result);
};
