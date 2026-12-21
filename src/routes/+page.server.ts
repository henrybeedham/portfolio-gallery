import {
	effectiveCoverId,
	getFeaturedAlbum,
	listHomeAlbums,
	nextAlbumExpiry
} from '#lib/server/albums.js';
import { isAlbumUnlocked } from '#lib/server/auth.js';
import { renderMarkdown } from '#lib/server/markdown.js';
import { createEnquiry, parseEnquiry } from '#lib/server/enquiries.js';
import { orderedPhotoIds, photoItems, randomSeed } from '#lib/server/photos.js';
import { clientIp, rateLimit } from '#lib/server/ratelimit.js';
import { shareWithVisitors } from '#lib/server/cdn.js';
import { getSettings } from '#lib/server/settings.js';
import { fail, type Cookies } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

const FEATURED_LIMIT = 24;

export const load: PageServerLoad = async (event) => {
	const { cookies, locals } = event;
	// The listing doesn't depend on the featured album, so the two are fetched side by side.
	const [featured, albums, expiry] = await Promise.all([
		featuredAlbum(cookies, locals.isAdmin),
		listHomeAlbums(),
		nextAlbumExpiry()
	]);
	// The same for every visitor, unless a password-protected album is featured (it can be unlocked).
	if (!featured?.passwordProtected) {
		shareWithVisitors(event, {
			expiresAt: expiry,
			seed: featured?.view.seed,
			images: [...(featured?.photos ?? []), ...albums.map((album) => album.cover)]
		});
	}
	return { featured, albums };
};

async function featuredAlbum(cookies: Cookies, isAdmin: boolean) {
	const album = await getFeaturedAlbum();
	if (!album) return null;
	const locked = !isAdmin && !!album.passwordHash && !isAlbumUnlocked(cookies, album);
	const view = {
		sort: album.sortOrder,
		tag: null,
		seed: album.sortOrder === 'random' ? randomSeed() : null
	};
	const [ids, coverId] = await Promise.all([
		orderedPhotoIds(album.id, view),
		locked ? effectiveCoverId(album.id) : null
	]);
	return {
		slug: album.slug,
		title: album.title,
		descriptionHtml: renderMarkdown(album.description),
		layout: album.layout,
		sortOrder: album.sortOrder,
		// Don't reveal how many photos a locked album holds.
		total: locked ? 0 : ids.length,
		locked,
		view,
		photos: locked ? [] : await photoItems(ids.slice(0, FEATURED_LIMIT)),
		cover: locked && coverId ? ((await photoItems([coverId]))[0] ?? null) : null,
		passwordProtected: !!album.passwordHash
	};
}

export const actions: Actions = {
	enquire: async (event) => {
		if (!getSettings().features.enquiries)
			return fail(404, { enquiry: { error: 'Enquiries are closed.' } });
		const data = await event.request.formData();
		const values = Object.fromEntries(
			['name', 'email', 'phone', 'eventDate', 'location', 'message'].map((name) => [
				name,
				String(data.get(name) ?? '')
			])
		);
		// A field people can't see: only bots fill it in. They're told it worked, so they move on.
		if (String(data.get('website') ?? '')) return { enquiry: { sent: true } };
		// Per visitor, plus a ceiling for the whole site so a flood can't fill the inbox.
		if (
			!(await rateLimit(`enquiry:${clientIp(event)}`, 5, 60 * 60 * 1000)) ||
			!(await rateLimit('enquiry-all', 60, 24 * 60 * 60 * 1000))
		) {
			return fail(429, {
				enquiry: { error: 'Too many enquiries have been sent. Please try again later.', values }
			});
		}
		const parsed = parseEnquiry(data);
		if (!parsed.ok) {
			return fail(400, { enquiry: { error: parsed.error, field: parsed.field, values } });
		}
		await createEnquiry(parsed.input, event.url.origin);
		return { enquiry: { sent: true } };
	}
};
