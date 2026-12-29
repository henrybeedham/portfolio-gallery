import crypto from 'node:crypto';
import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
import { announceSetupCode, isSetUp } from '#lib/server/account.js';
import { appTokenFor, isAppRequest } from '#lib/server/app-auth.js';
import { isAdminSession } from '#lib/server/auth.js';
import { purgeIfChanged, shareNotFound } from '#lib/server/cdn.js';
import { recordError } from '#lib/server/errors.js';
import { disabledFeatureFor } from '#lib/server/features.js';
import { backfillSmallThumbnails } from '#lib/server/photos.js';
import { keepPage, keptPage, pageGeneration } from '#lib/server/page-cache.js';
import { queueMissingPlaceholders } from '#lib/server/placeholders.js';
import { ready } from '#lib/server/ready.js';
import { background, serverless } from '#lib/server/runtime.js';
import { openBeforeSetup } from '#lib/server/setup.js';
import { refreshIfStale } from '#lib/server/snapshot.js';
import { storageCsp } from '#lib/server/storage/index.js';
import { queueMissingPreviews } from '#lib/server/video-preview.js';

export const init: ServerInit = async () => {
	// A promise nobody waited for failed: report it rather than stop the server.
	process.on('unhandledRejection', (reason) => {
		console.error('[gallery] Unhandled rejection:', reason);
		void recordError({ source: 'server', error: reason, path: '(background)' });
	});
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

/** Browser features the site never uses, turned off for its pages and anything they embed. */
const PERMISSIONS_POLICY =
	'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** OAuth endpoints for MCP apps, which may run in a browser on another site. Neither uses cookies. */
const CROSS_ORIGIN_PATHS = new Set(['/oauth/register', '/oauth/token']);

/** Takes no cookies as proof of anything, so a form can't be sent to it in someone's name. */
const withoutCookies = (path: string) => CROSS_ORIGIN_PATHS.has(path) || isAppRequest(path);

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
	const { media, connect } = storageCsp(admin);
	if (!media.length && !connect.length) return;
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
		if (!values.length) return;
		const current = directives.get(name) ?? [...(directives.get('default-src') ?? ["'self'"])];
		directives.set(name, [...new Set([...current, ...values])]);
	};
	add('media-src', media);
	add('connect-src', connect);
	response.headers.set(
		'content-security-policy',
		[...directives].map(([name, values]) => [name, ...values].join(' ')).join('; ')
	);
}

/**
 * Fonts and icons are the same for everyone and versioned in their URLs, so a CDN in front of the
 * app (Vercel's, Cloudflare…) may keep them too, and answer for the app. `public, max-age` alone
 * only reaches browsers on some CDNs, Vercel's among them.
 */
function shareWithCdn(path: string, response: Response) {
	if (!path.startsWith('/site/fonts/') && !path.startsWith('/site/icon/')) return;
	const cacheControl = response.headers.get('cache-control') ?? '';
	if (/\bpublic\b/.test(cacheControl) && !response.headers.has('cdn-cache-control')) {
		response.headers.set('cdn-cache-control', cacheControl);
	}
}

const acceptsGzip = (request: Request) =>
	/\bgzip\b/.test(request.headers.get('accept-encoding') ?? '');

const COMPRESSIBLE = /^(?:text\/html|application\/json)\b/;

/**
 * Gzips pages and JSON. Static assets are precompressed at build time; images and ZIPs don't shrink.
 * Vercel's CDN compresses responses itself (with Brotli, too), so there it's left to that.
 */
function gzip(request: Request, response: Response) {
	if (
		process.env.VERCEL ||
		!response.body ||
		response.headers.has('content-encoding') ||
		!COMPRESSIBLE.test(response.headers.get('content-type') ?? '') ||
		!acceptsGzip(request)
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
		} else if (isForm(event.request) && !withoutCookies(event.url.pathname)) {
			return new Response('Cross-site form submissions are forbidden', { status: 403 });
		}
	}

	// A feature turned off under Settings → Features has no endpoints. Its admin pages answer with
	// the themed 404 from their layout (requireFeature), so those are let through to it.
	if (disabledFeatureFor(event.url.pathname)) {
		const path = event.url.pathname;
		const page =
			path.startsWith('/admin/') &&
			!path.startsWith('/admin/api/') &&
			event.request.method === 'GET' &&
			(event.isDataRequest || /text\/html/.test(event.request.headers.get('accept') ?? ''));
		if (!page) return new Response('Not found', { status: 404 });
	}

	// The iPhone app is signed in by its token. Its API never goes by the session cookie.
	const appToken = await appTokenFor(event);
	if (appToken) event.locals.appToken = appToken;
	event.locals.isAdmin =
		!!appToken || (!isAppRequest(event.url.pathname) && isAdminSession(event.cookies));

	// Pages that are the same for every visitor are kept once rendered (page-cache.ts). The request's
	// own address is the key, since event.url leaves out what marks a data request.
	const { pathname, search } = new URL(event.request.url);
	const pageKey =
		event.request.method === 'GET' && !event.locals.isAdmin
			? `${acceptsGzip(event.request) ? 'gzip' : 'plain'} ${event.url.origin}${pathname}${search}`
			: null;
	const kept = pageKey && keptPage(pageKey);
	if (kept) return kept;
	const since = pageGeneration();

	const response = await resolve(event);

	allowStorage(response, event.locals.isAdmin);
	shareWithCdn(event.url.pathname, response);
	shareNotFound(event, response);
	purgeIfChanged();
	response.headers.set('x-frame-options', 'SAMEORIGIN');
	response.headers.set('x-content-type-options', 'nosniff');
	response.headers.set('referrer-policy', 'strict-origin-when-cross-origin');
	response.headers.set('permissions-policy', PERMISSIONS_POLICY);
	if (event.url.protocol === 'https:') {
		response.headers.set('strict-transport-security', 'max-age=31536000');
	}
	const finished = gzip(event.request, response);
	return pageKey && event.locals.keepUntil
		? keepPage(pageKey, finished, event.locals.keepUntil, since)
		: finished;
};

/**
 * Unexpected errors (not `error(404)` and the like, which are expected): logged, kept under
 * Settings → Errors, sent to SENTRY_DSN if set, and shown to the visitor with a reference to quote.
 */
export const handleError: HandleServerError = ({ kind, error, event }) => {
	// `error(…)` from the app, 404s and validation failures are expected, and say what happened.
	if (kind !== 'unknown') return;
	const status = 500;
	const reference = crypto.randomBytes(4).toString('hex');
	console.error(
		`[gallery] ${event.request.method} ${event.url.pathname} failed (reference ${reference}):`,
		error
	);
	background(
		recordError({
			source: 'server',
			error,
			path: event.url.pathname,
			method: event.request.method,
			userAgent: event.request.headers.get('user-agent') ?? '',
			status,
			reference,
			origin: event.url.origin
		})
	);
	return { message: 'Something went wrong on our side.', reference };
};
