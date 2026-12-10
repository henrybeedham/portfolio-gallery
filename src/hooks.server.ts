import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { announceSetupCode, isSetUp } from '#lib/server/account.js';
import { isAdminSession } from '#lib/server/auth.js';
import { backfillSmallThumbnails } from '#lib/server/photos.js';
import { queueMissingPlaceholders } from '#lib/server/placeholders.js';
import { ready } from '#lib/server/ready.js';
import { serverless, setWaitUntil } from '#lib/server/runtime.js';
import { openBeforeSetup } from '#lib/server/setup.js';
import { refreshIfStale } from '#lib/server/snapshot.js';
import { storageOrigins } from '#lib/server/storage/index.js';
import { queueMissingPreviews } from '#lib/server/video-preview.js';

export const init: ServerInit = async () => {
	try {
		await ready();
	} catch (error) {
		// Requests answer with what's wrong (handle, below), rather than the server not starting.
		console.error(error);
		return;
	}
	// Catching up on old work only makes sense in a server that keeps running.
	if (serverless) return;
	// Videos uploaded before previews existed, or while ffmpeg was missing.
	void queueMissingPreviews();
	// Photos uploaded before the blurred placeholders existed.
	void queueMissingPlaceholders();
	// Photos uploaded before the smaller grid thumbnails existed.
	void backfillSmallThumbnails();
};

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** OAuth endpoints for MCP apps, which may run in a browser on another site. Neither uses cookies. */
const CROSS_ORIGIN_PATHS = new Set(['/oauth/register', '/oauth/token']);

/** What a plain HTML form can send, which is what a cross-site form attack would use. */
function isForm(request: Request) {
	const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
	return (
		!type ||
		type === 'application/x-www-form-urlencoded' ||
		type === 'multipart/form-data' ||
		type === 'text/plain'
	);
}
/**
 * Lets pages reach the storage when photos are kept in a bucket or Blob store: videos play from
 * there (media-src), and the admin's uploader sends files there (connect-src).
 */
function allowStorage(response: Response, admin: boolean) {
	const policy = response.headers.get('content-security-policy');
	if (!policy) return;
	const origins = storageOrigins();
	if (!origins.serve.length && !origins.upload.length) return;
	const directives = new Map(
		policy
			.split(';')
			.map((part) => part.trim())
			.filter(Boolean)
			.map((part) => {
				const [name, ...values] = part.split(/\s+/);
				return [name, values] as const;
			})
	);
	const add = (name: string, values: string[]) => {
		const current = directives.get(name) ?? [...(directives.get('default-src') ?? ["'self'"])];
		directives.set(name, [...new Set([...current, ...values])]);
	};
	add('media-src', origins.serve);
	if (admin) add('connect-src', origins.upload);
	response.headers.set(
		'content-security-policy',
		[...directives].map(([name, values]) => [name, ...values].join(' ')).join('; ')
	);
}

const COMPRESSIBLE = /^(?:text\/html|application\/json)\b/;

/** Gzips pages and JSON. Static assets are precompressed at build time; images and ZIPs don't shrink. */
function gzip(request: Request, response: Response) {
	if (
		!response.body ||
		response.headers.has('content-encoding') ||
		!COMPRESSIBLE.test(response.headers.get('content-type') ?? '') ||
		!/\bgzip\b/.test(request.headers.get('accept-encoding') ?? '')
	) {
		return response;
	}
	const headers = new Headers(response.headers);
	headers.set('content-encoding', 'gzip');
	headers.delete('content-length');
	headers.append('vary', 'Accept-Encoding');
	return new Response(response.body.pipeThrough(new CompressionStream('gzip')), {
		status: response.status,
		statusText: response.statusText,
		headers
	});
}

if (process.env.VERCEL) {
	// Lets background work (placeholders, the backup after a deploy) finish after the response.
	const { waitUntil } = await import('@vercel/functions');
	setWaitUntil(waitUntil);
}

export const handle: Handle = async ({ event, resolve }) => {
	try {
		await ready();
	} catch (error) {
		console.error(error);
		const message = (error as Error).message.replace(/^\[gallery\] /, '');
		return new Response(`The site can’t start yet.\n\n${message}\n`, {
			status: 503,
			headers: { 'content-type': 'text/plain; charset=utf-8', 'retry-after': '30' }
		});
	}
	await refreshIfStale();

	// A new site leads everywhere to the setup wizard until it has an admin account.
	if (!isSetUp() && !openBeforeSetup(event.url.pathname)) {
		announceSetupCode();
		const wantsPage =
			event.request.method === 'GET' &&
			/text\/html/.test(event.request.headers.get('accept') ?? '');
		if (wantsPage) {
			return new Response(null, { status: 303, headers: { location: '/setup' } });
		}
		return Response.json(
			{ message: 'This site hasn’t been set up yet. Open it in a browser to set it up.' },
			{ status: 503, headers: { 'retry-after': '60' } }
		);
	}

	// No state-changing request may come from another site: forms, JSON and binary requests
	// (uploads, admin API) alike. This replaces SvelteKit's own check (off in vite.config.ts), which
	// also refuses forms sent without an Origin header, as browsers that don't send one might; MCP
	// apps calling the OAuth token endpoint don't send one either, and it uses no cookies.
	if (!SAFE_METHODS.has(event.request.method)) {
		const origin = event.request.headers.get('origin');
		if (origin) {
			let host: string | null = null;
			try {
				host = new URL(origin).host;
			} catch {
				host = null;
			}
			if (host !== event.url.host && !CROSS_ORIGIN_PATHS.has(event.url.pathname)) {
				return new Response('Cross-site request blocked', { status: 403 });
			}
		} else if (isForm(event.request) && !CROSS_ORIGIN_PATHS.has(event.url.pathname)) {
			return new Response('Cross-site form submissions are forbidden', { status: 403 });
		}
	}

	event.locals.isAdmin = isAdminSession(event.cookies);

	const response = await resolve(event);

	allowStorage(response, event.locals.isAdmin);
	response.headers.set('x-frame-options', 'SAMEORIGIN');
	response.headers.set('x-content-type-options', 'nosniff');
	response.headers.set('referrer-policy', 'strict-origin-when-cross-origin');
	if (event.url.protocol === 'https:') {
		response.headers.set('strict-transport-security', 'max-age=31536000');
	}
	return gzip(event.request, response);
};
