import { error, fail, redirect } from '@sveltejs/kit';
import {
	albumIsExpired,
	albumPhotoCount,
	effectiveCoverId,
	getAlbumById,
	getAlbumBySlug,
	isIndexable,
	type Album
} from '#lib/server/albums.js';
import { albumAccess } from '#lib/server/access.js';
import { openImages, shareWithVisitors } from '#lib/server/cdn.js';
import { unlockAlbum, verifyPassword } from '#lib/server/auth.js';
import { markdownSummary, renderMarkdown } from '#lib/server/markdown.js';
import { albumTags, getPhoto, orderedPhotos, PAGE_SIZE, photoItems } from '#lib/server/photos.js';
import { clientIp, rateLimit } from '#lib/server/ratelimit.js';
import { albumSections } from '#lib/server/sections.js';
import { getSettings } from '#lib/server/settings.js';
import { withImageUrls } from '#lib/server/storage/index.js';
import { albumPageTheme } from '#lib/server/themes.js';
import { parseView } from '#lib/server/view.js';
import type { ViewSection } from '#lib/types.js';
import type { Actions, PageServerLoad } from './$types';

function publicAlbum(album: Album) {
	return {
		id: album.id,
		slug: album.slug,
		title: album.title,
		albumDate: album.albumDate,
		expiresAt: album.expiresAt,
		layout: album.layout,
		sortOrder: album.sortOrder,
		sectionsCollapsed: album.sectionsCollapsed,
		hasPassword: !!album.passwordHash,
		isPublic: album.isPublic
	};
}

const PREVIEW_COUNT = 6;

/** The album's sections that have photos in this view, with where each starts and a preview. */
async function viewSections(
	albumId: number,
	ordered: { id: number; section: number | null }[]
): Promise<ViewSection[]> {
	const found = new Map<number, { count: number; start: number; ids: number[] }>();
	ordered.forEach((row, index) => {
		if (row.section === null) return;
		const entry = found.get(row.section);
		if (!entry) found.set(row.section, { count: 1, start: index, ids: [row.id] });
		else {
			entry.count++;
			if (entry.ids.length < PREVIEW_COUNT) entry.ids.push(row.id);
		}
	});
	const sections = await albumSections(albumId);
	const views = await Promise.all(
		sections.map(async (section) => {
			const entry = found.get(section.id);
			if (!entry) return [];
			return [
				{ ...section, count: entry.count, start: entry.start, preview: await photoItems(entry.ids) }
			];
		})
	);
	return views.flat();
}

/** The cover for link previews; the media route serves it even while the album is locked. */
async function shareImage(albumId: number) {
	const id = await effectiveCoverId(albumId);
	const photo = id ? await getPhoto(id) : undefined;
	return photo ? { key: photo.key, v: photo.version, w: photo.width, h: photo.height } : null;
}

/** The photo shown blurred behind the album's title, if it has one. */
async function backgroundImage(album: Album) {
	const row = album.backgroundPhotoId ? await getPhoto(album.backgroundPhotoId) : undefined;
	if (!row || row.album_id !== album.id) return null;
	const [image] = await withImageUrls(
		[{ key: row.key, v: row.version, w: row.width, h: row.height }],
		() => openImages({ ...album, locked: !!album.passwordHash })
	);
	return image;
}

function contact() {
	const settings = getSettings();
	return { email: settings.contactEmail, phone: settings.contactPhone };
}

export const load: PageServerLoad = async (event) => {
	const { params, url, cookies, locals, setHeaders } = event;
	const album = await getAlbumBySlug(params.slug);
	if (!album) error(404, 'Gallery not found');

	const preview = locals.isAdmin && url.searchParams.has('preview');
	const access = albumAccess(album, { cookies, isAdmin: locals.isAdmin, preview });

	if (access === 'not_found') error(404, 'Gallery not found');

	// Only albums reachable from the homepage are for search engines; the rest are link-only.
	const indexable = isIndexable(album);
	if (!indexable) setHeaders({ 'x-robots-tag': 'noindex' });

	// Started now, so it runs alongside the queries below.
	const share = access === 'expired' ? Promise.resolve(null) : shareImage(album.id);
	const base = async () => ({
		indexable,
		summary: access === 'ok' ? markdownSummary(album.description) : '',
		theme: albumPageTheme(album),
		album: publicAlbum(album),
		preview,
		expired: albumIsExpired(album),
		origin: url.origin,
		shareImage: await share
	});

	if (access === 'expired') {
		return { ...(await base()), status: 'expired' as const, contact: contact() };
	}

	if (access === 'locked') {
		return { ...(await base()), status: 'locked' as const };
	}

	// Independent of each other, so they're asked for at once rather than one after another.
	const [tags, albumCount, background] = await Promise.all([
		albumTags(album.id),
		albumPhotoCount(album.id),
		backgroundImage(album)
	]);
	const view = parseView(url, album, tags);
	const ordered = await orderedPhotos(album.id, view);
	const ids = ordered.map((row) => row.id);
	const [sections, photos] = await Promise.all([
		viewSections(album.id, ordered),
		photoItems(ids.slice(0, PAGE_SIZE))
	]);

	if (!album.passwordHash) {
		shareWithVisitors(event, {
			expiresAt: album.expiresAt,
			seed: view.seed,
			images: [...photos, ...sections.flatMap((section) => section.preview), background]
		});
	}
	return {
		...(await base()),
		status: 'ok' as const,
		descriptionHtml: renderMarkdown(album.description),
		tags,
		sections,
		view,
		photos,
		total: ids.length,
		albumCount,
		background
	};
};

export const actions: Actions = {
	unlock: async (event) => {
		const { request, params, cookies, url } = event;
		const album = await getAlbumBySlug(params.slug);
		if (!album || !album.passwordHash) redirect(303, `/${params.slug}`);

		// Per visitor, plus a ceiling per album so guessing from many addresses stays slow.
		if (
			!(await rateLimit(`unlock:${clientIp(event)}:${album.id}`, 10, 5 * 60 * 1000)) ||
			!(await rateLimit(`unlock-album:${album.id}`, 200, 60 * 60 * 1000))
		) {
			return fail(429, { error: 'Too many attempts. Please wait a few minutes and try again.' });
		}

		const data = await request.formData();
		const password = String(data.get('password') ?? '');
		// Re-read in case the album changed between render and submit.
		const current = (await getAlbumById(album.id))!;
		if (!password || !(await verifyPassword(password, current.passwordHash))) {
			return fail(400, { error: 'That password is incorrect. Please try again.' });
		}

		unlockAlbum({ cookies, url }, current);
		const next = String(data.get('next') ?? '');
		redirect(303, next.startsWith(`/${album.slug}`) ? next : `/${album.slug}`);
	}
};
