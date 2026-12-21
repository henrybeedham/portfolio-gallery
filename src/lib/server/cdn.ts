/**
 * On Vercel, public pages that are the same for every visitor are kept by its CDN, which answers
 * for the app until something changes: no function call (and no cold start) per visit, which is
 * most of what makes the site fast there and keeps it inside the free plan's limits.
 *
 * - Only for visitors: an admin's response is never kept. Public pages served from the CDN show the
 *   admin's links from a hint cookie instead (admin-hint.svelte.ts).
 * - Only pages that look the same with any cookie: no password-protected albums.
 * - Kept for an hour, then served stale while it's refreshed, five hours in all at most: the signed
 *   image URLs in the page (`withImageUrls`) last six hours or more. Never past an album's expiry.
 * - Every change made in the admin (and through Lightroom or MCP) empties it (`purgeAfterChange`).
 *
 * A server (Docker) has no CDN, so it keeps the same pages in memory instead (page-cache.ts).
 */
import { dev } from '$app/env';
import type { RequestEvent } from '@sveltejs/kit';
import { background, serverless } from './runtime.js';

const TAG = 'gallery-pages';
const FRESH = 60 * 60;
const STALE = 4 * 60 * 60;
/** Requests whose data depends on who's asking: an admin's preview, SvelteKit's reloads. */
const PERSONAL_PARAMS = ['preview', 'x-sveltekit-invalidated'];

const enabled = () => Boolean(process.env.VERCEL);

/**
 * Marks the response as one to keep for every visitor, in the CDN or a server's memory. `expiresAt`
 * is when the content stops being shown (an album's expiry), which it mustn't be kept past. `seed`
 * is the view's shuffle, if it has one: a server only keeps a shuffled page when its address names
 * the seed, so each visit still gets its own order.
 */
export function shareWithVisitors(
	event: Pick<RequestEvent, 'locals' | 'url' | 'setHeaders'>,
	expiresAt?: string | null,
	seed?: number | null
) {
	if (event.locals.isAdmin) return;
	if (PERSONAL_PARAMS.some((name) => event.url.searchParams.has(name))) return;
	let fresh = FRESH;
	let stale = STALE;
	if (expiresAt) {
		const left = Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000);
		if (left < 120) return;
		fresh = Math.min(fresh, left);
		stale = Math.min(stale, left - fresh);
	}
	if (!enabled()) {
		const shuffled = seed != null && event.url.searchParams.get('seed') !== String(seed);
		if (!serverless && !dev && !shuffled) event.locals.keepUntil = Date.now() + fresh * 1000;
		return;
	}
	event.setHeaders({
		'vercel-cdn-cache-control': `public, max-age=${fresh}${stale > 0 ? `, stale-while-revalidate=${stale}` : ''}`,
		'vercel-cache-tag': TAG
	});
}

/** Where admin changes come from: the admin area, setup, the Lightroom plugin and MCP. */
const CHANGES = /^\/(?:admin|setup|api\/lightroom|mcp)(?:\/|$)/;
/** Requests there that only read, though they're POSTs: ⌘K search and the invoice preview. */
const READS = /^\/admin\/(?:api\/search|api\/invoices\/preview)(?:\/|$)/;

/** Empties the CDN of public pages after a change: any successful write from the admin side. */
export function purgeAfterChange(request: Request, path: string, status: number) {
	if (!enabled() || request.method === 'GET' || request.method === 'HEAD') return;
	if (status >= 400 || !CHANGES.test(path) || READS.test(path)) return;
	background(
		// Loaded only here: the package's index is a few hundred modules (runtime.ts).
		// Deleted rather than marked stale, so the next visit (often the admin's own) sees the change.
		import('@vercel/functions').then(({ dangerouslyDeleteByTag }) => dangerouslyDeleteByTag(TAG))
	);
}
