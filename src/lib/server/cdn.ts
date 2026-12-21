/**
 * On Vercel, public pages that are the same for every visitor are kept by its CDN, which answers
 * for the app until something changes: no function call (and no cold start) per visit, which is
 * most of what makes the site fast there and keeps it inside the free plan's limits.
 *
 * - Only for visitors: an admin's response is never kept. Public pages served from the CDN show the
 *   admin's links from a hint cookie instead (admin-hint.svelte.ts).
 * - Only pages that look the same with any cookie: no password-protected albums.
 * - Fresh for an hour, then served stale while it's refreshed: for a month, or four hours if the
 *   page has signed image URLs in it (`withImageUrls`), which last six hours or more. Never past an
 *   album's expiry.
 * - Any write that could show on a public page empties it (`purgeIfChanged`, page-cache.ts).
 *
 * Photos in a Vercel Blob store go through the CDN as well, when anyone may see them (`openImages`,
 * `keptImage`). Straight from Blob, every view counts towards the free plan's 10 GB a month of Blob
 * transfer; from the CDN it's towards 100 GB. Their addresses don't change every few hours, either,
 * so browsers keep them, and the pages they're in can be kept for longer.
 *
 * A server (Docker) has no CDN, so it keeps the same pages in memory instead (page-cache.ts).
 */
import { dev } from '$app/env';
import type { RequestEvent } from '@sveltejs/kit';
import type { ImageRef } from '#lib/types.js';
import { isExpired } from '#lib/utils.js';
import { pageGeneration } from './page-cache.js';
import { afterBackground, background, serverless } from './runtime.js';
import { storage, storageConfig } from './storage/index.js';

const TAG = 'gallery-pages';
const IMAGES_TAG = 'gallery-images';
const albumTag = (id: number) => `gallery-album-${id}`;

const HOUR = 60 * 60;
const FRESH = HOUR;
const STALE = 30 * 24 * HOUR;
/** For pages with signed image URLs in them. */
const STALE_SIGNED = 4 * HOUR;
const IMAGE_FRESH = 30 * 24 * HOUR;
/** Requests whose data depends on who's asking: an admin's preview, SvelteKit's reloads. */
const PERSONAL_PARAMS = ['preview', 'x-sveltekit-invalidated'];

const enabled = () => Boolean(process.env.VERCEL);

const secondsUntil = (iso: string) => Math.floor((new Date(iso).getTime() - Date.now()) / 1000);

interface Shared {
	/** When the content stops being shown (an album's expiry), which it mustn't be kept past. */
	expiresAt?: string | null;
	/**
	 * The view's shuffle, if it has one: a server only keeps a shuffled page when its address names
	 * the seed, so each visit still gets its own order.
	 */
	seed?: number | null;
	/** Every image in the page, since signed URLs limit how long it can be kept. */
	images: (ImageRef | null | undefined)[];
}

/** Marks the response as one to keep for every visitor, in the CDN or a server's memory. */
export function shareWithVisitors(
	event: Pick<RequestEvent, 'locals' | 'url' | 'setHeaders'>,
	{ expiresAt, seed, images }: Shared
) {
	if (event.locals.isAdmin) return;
	if (PERSONAL_PARAMS.some((name) => event.url.searchParams.has(name))) return;
	let fresh = FRESH;
	let stale = images.some((image) => image?.src) ? STALE_SIGNED : STALE;
	if (expiresAt) {
		const left = secondsUntil(expiresAt);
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

/**
 * Addresses that can never be a page (`/wp-login.php`, `/favicon.ico`), which bots ask for all day:
 * the CDN keeps the 404. An album's address can't have a dot in it, and one without a route can't
 * gain one before the next deployment. Other missing pages may be a private album, which its owner
 * can see, so they aren't kept.
 */
export function shareNotFound(
	event: Pick<RequestEvent, 'locals' | 'url' | 'route' | 'request'>,
	response: Response
) {
	if (!enabled() || response.status !== 404 || event.locals.isAdmin) return;
	if (event.request.method !== 'GET' || response.headers.has('set-cookie')) return;
	const { id } = event.route;
	if (id !== null && !(id === '/[slug]' && event.url.pathname.includes('.'))) return;
	response.headers.set('vercel-cdn-cache-control', `public, max-age=${24 * HOUR}`);
}

/* ------------------------------------------------------------------- images */

interface AlbumAccess {
	isPublic: boolean;
	locked: boolean;
	expiresAt: string | null;
}

const imagesThroughCdn = () => enabled() && storageConfig()?.kind === 'blob';

/**
 * Whether the album's thumbnails come through the CDN at their own address (/media/…), rather than
 * from signed URLs: only in a Blob store on Vercel, and only when anyone may see them.
 */
export function openImages(album: AlbumAccess): boolean {
	return imagesThroughCdn() && album.isPublic && !album.locked && !isExpired(album.expiresAt);
}

/**
 * An image from the Blob store as a response the CDN keeps, or null if it isn't to be kept or
 * isn't there. Its address must change with its contents (`?v=`). `album` is the one whose access
 * decides who sees it; without one, it's an image that's always public.
 */
export async function keptImage(
	key: string,
	album?: AlbumAccess & { id: number }
): Promise<Response | null> {
	if (album ? !openImages(album) : !imagesThroughCdn()) return null;
	const body = await storage().read(key, { fresh: true });
	if (!body) return null;
	const left = album?.expiresAt ? Math.max(0, secondsUntil(album.expiresAt)) : Infinity;
	return new Response(new Uint8Array(body), {
		headers: {
			'content-type': 'image/webp',
			'content-length': String(body.length),
			'cache-control':
				left === Infinity ? 'public, max-age=31536000, immutable' : `public, max-age=${left}`,
			'vercel-cdn-cache-control': `public, max-age=${Math.min(IMAGE_FRESH, left)}`,
			'vercel-cache-tag': album ? `${IMAGES_TAG},${albumTag(album.id)}` : IMAGES_TAG
		}
	});
}

/* ------------------------------------------------------------------ purging */

let purged = 0;
const staleTags = new Set<string>();

/** Call when fewer people may see an album's photos, or some have gone. Every album without an id. */
export function forgetImages(albumId?: number) {
	if (enabled()) staleTags.add(albumId === undefined ? IMAGES_TAG : albumTag(albumId));
}

/** What the pages were last known to match: a new instance has changed nothing yet. */
export function startPurging() {
	purged = pageGeneration();
}

/**
 * Empties the CDN of public pages if anything they show may have changed since the last time:
 * after each request, and after background work (placeholders, for one).
 */
export function purgeIfChanged() {
	if (!enabled()) return;
	const tags = [...staleTags];
	staleTags.clear();
	if (purged !== pageGeneration()) {
		purged = pageGeneration();
		tags.push(TAG);
	}
	if (!tags.length) return;
	background(
		// Loaded only here: the package's index is a few hundred modules (runtime.ts).
		// Deleted rather than marked stale, so the next visit (often the admin's own) sees the change.
		import('@vercel/functions').then(({ dangerouslyDeleteByTag }) => dangerouslyDeleteByTag(tags))
	);
}

afterBackground(purgeIfChanged);
