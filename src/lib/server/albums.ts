import { all, get, run, transaction, insert } from './db.js';
import { deliverJobsForAlbum } from './delivery.js';
import { getSettings } from './settings.js';
import { forgetImages, openImages } from './cdn.js';
import { withImageUrls } from './storage/index.js';
import type { AlbumCardData, ImageRef, Layout, Scheme, SortOrder } from '#lib/types.js';
import { isExpired } from '#lib/utils.js';

export interface Album {
	id: number;
	title: string;
	slug: string;
	description: string;
	albumDate: string | null;
	isPublic: boolean;
	/** Listed on the homepage, which is also what lets search engines index it (`isIndexable`). */
	showOnHome: boolean;
	passwordHash: string | null;
	expiresAt: string | null;
	/** Theme id, or null to use the site's theme. */
	theme: string | null;
	/** Scheme, or null to use the site's. */
	scheme: Scheme | null;
	layout: Layout;
	sortOrder: SortOrder;
	/** The album page opens with its sections collapsed to a few small previews. */
	sectionsCollapsed: boolean;
	coverPhotoId: number | null;
	backgroundPhotoId: number | null;
	views: number;
	photoDownloads: number;
	albumDownloads: number;
	createdAt: string;
	updatedAt: string;
}

interface AlbumRow {
	id: number;
	title: string;
	slug: string;
	description: string;
	album_date: string | null;
	is_public: number;
	show_on_home: number;
	password_hash: string | null;
	expires_at: string | null;
	theme: string | null;
	scheme: string | null;
	layout: string;
	sort_order: string;
	sections_collapsed: number;
	cover_photo_id: number | null;
	background_photo_id: number | null;
	views: number;
	photo_downloads: number;
	album_downloads: number;
	created_at: string;
	updated_at: string;
}

function mapAlbum(row: AlbumRow): Album {
	return {
		id: row.id,
		title: row.title,
		slug: row.slug,
		description: row.description,
		albumDate: row.album_date,
		isPublic: !!row.is_public,
		showOnHome: !!row.show_on_home,
		passwordHash: row.password_hash,
		expiresAt: row.expires_at,
		theme: row.theme,
		scheme:
			row.scheme === 'system' || row.scheme === 'light' || row.scheme === 'dark'
				? row.scheme
				: null,
		layout: row.layout === 'masonry' ? 'masonry' : 'grid',
		sortOrder: (['oldest', 'newest', 'random'].includes(row.sort_order)
			? row.sort_order
			: 'oldest') as SortOrder,
		sectionsCollapsed: !!row.sections_collapsed,
		coverPhotoId: row.cover_photo_id,
		backgroundPhotoId: row.background_photo_id,
		views: row.views,
		photoDownloads: row.photo_downloads,
		albumDownloads: row.album_downloads,
		createdAt: row.created_at,
		updatedAt: row.updated_at
	};
}

const RESERVED_SLUGS = new Set([
	'admin',
	'api',
	'media',
	'site',
	'healthz',
	// The first-run wizard.
	'setup',
	// The MCP server and its OAuth endpoints (mcp.ts, oauth.ts).
	'mcp',
	'oauth',
	'_app',
	'favicon.svg',
	'robots.txt',
	'sitemap.xml'
]);

export async function validateSlug(slug: string, exceptId?: number): Promise<string | null> {
	if (!slug) return 'A URL slug is required.';
	if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))
		return 'Use lowercase letters, numbers and single hyphens only.';
	if (RESERVED_SLUGS.has(slug)) return `“${slug}” is reserved. Please choose another slug.`;
	const existing = await get<{ id: number }>('SELECT id FROM albums WHERE slug = ?', slug);
	if (existing && existing.id !== exceptId) return 'Another album already uses this slug.';
	return null;
}

export async function getAlbumById(id: number): Promise<Album | undefined> {
	const row = await get<AlbumRow>('SELECT * FROM albums WHERE id = ?', id);
	return row && mapAlbum(row);
}

export async function getAlbumBySlug(slug: string): Promise<Album | undefined> {
	const row = await get<AlbumRow>('SELECT * FROM albums WHERE slug = ?', slug);
	return row && mapAlbum(row);
}

export function albumIsExpired(album: Pick<Album, 'expiresAt'>) {
	return isExpired(album.expiresAt);
}

export type AlbumInput = Pick<
	Album,
	| 'title'
	| 'slug'
	| 'description'
	| 'albumDate'
	| 'isPublic'
	| 'showOnHome'
	| 'expiresAt'
	| 'theme'
	| 'scheme'
	| 'layout'
	| 'sortOrder'
	| 'sectionsCollapsed'
> & { passwordHash: string | null };

export async function createAlbum(input: AlbumInput): Promise<number> {
	return transaction(async () => {
		const newId = await insert(
			`INSERT INTO albums (title, slug, description, album_date, is_public, show_on_home,
				password_hash, expires_at, theme, scheme, layout, sort_order, sections_collapsed)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			input.title,
			input.slug,
			input.description,
			input.albumDate,
			input.isPublic,
			input.showOnHome,
			input.passwordHash,
			input.expiresAt,
			input.theme,
			input.scheme,
			input.layout,
			input.sortOrder,
			input.sectionsCollapsed
		);
		return newId;
	});
}

export async function updateAlbum(id: number, input: AlbumInput) {
	const before = await getAlbumById(id);
	await transaction(async () => {
		await run(
			`UPDATE albums SET title = ?, slug = ?, description = ?, album_date = ?, is_public = ?, show_on_home = ?,
				password_hash = ?, expires_at = ?, theme = ?, scheme = ?, layout = ?,
				sort_order = ?, sections_collapsed = ?, updated_at = iso_now()
			 WHERE id = ?`,
			input.title,
			input.slug,
			input.description,
			input.albumDate,
			input.isPublic,
			input.showOnHome,
			input.passwordHash,
			input.expiresAt,
			input.theme,
			input.scheme,
			input.layout,
			input.sortOrder,
			input.sectionsCollapsed,
			id
		);
		await deliverJobsForAlbum(id);
	});
	// Only when who may see the photos (or find them in a search) has changed.
	if (
		before &&
		(before.isPublic !== !!input.isPublic ||
			before.showOnHome !== !!input.showOnHome ||
			before.passwordHash !== input.passwordHash ||
			before.expiresAt !== input.expiresAt)
	) {
		forgetImages(id);
	}
}

/** Makes an album public or private on its own, as from the album page's status notes. */
export async function setAlbumPublic(id: number, isPublic: boolean) {
	await transaction(async () => {
		await run(`UPDATE albums SET is_public = ?, updated_at = iso_now() WHERE id = ?`, isPublic, id);
		await deliverJobsForAlbum(id);
	});
	forgetImages(id);
}

/** Changes just the title, as when a collection is renamed in Lightroom. The address stays. */
export async function renameAlbum(id: number, title: string) {
	await run(`UPDATE albums SET title = ?, updated_at = iso_now() WHERE id = ?`, title, id);
}

/** How many albums have chosen each theme (albums following the site's theme aren't counted). */
export async function albumThemeCounts(): Promise<Map<string, number>> {
	const rows = await all<{ theme: string; n: number }>(
		'SELECT theme, COUNT(*) AS n FROM albums WHERE theme IS NOT NULL GROUP BY theme'
	);
	return new Map(rows.map((row) => [row.theme, row.n]));
}

export async function setAlbumImage(
	id: number,
	field: 'cover' | 'background',
	photoId: number | null
) {
	const column = field === 'cover' ? 'cover_photo_id' : 'background_photo_id';
	await run(`UPDATE albums SET ${column} = ? WHERE id = ?`, photoId, id);
}

/** The explicit cover, or the earliest photo when none has been chosen. */
const EFFECTIVE_COVER = `COALESCE(
	(SELECT p.id FROM photos p WHERE p.id = a.cover_photo_id AND p.album_id = a.id),
	(SELECT p.id FROM photos p WHERE p.album_id = a.id ORDER BY COALESCE(p.taken_at, p.created_at), p.id LIMIT 1)
)`;

export async function effectiveCoverId(albumId: number): Promise<number | null> {
	const row = await get<{ cover: number | null }>(
		`SELECT ${EFFECTIVE_COVER} AS cover FROM albums a WHERE a.id = ?`,
		albumId
	);
	return row?.cover ?? null;
}

interface ListingRow {
	id: number;
	slug: string;
	title: string;
	album_date: string | null;
	password_hash: string | null;
	expires_at: string | null;
	is_public: number;
	show_on_home: number;
	created_at: string;
	views: number;
	photo_downloads: number;
	album_downloads: number;
	count: number;
	cover_key: string | null;
	cover_v: number | null;
	cover_w: number | null;
	cover_h: number | null;
}

const LISTING_SQL = `
	SELECT a.id, a.slug, a.title, a.album_date, a.password_hash, a.expires_at, a.is_public, a.show_on_home,
		a.created_at, a.views, a.photo_downloads, a.album_downloads,
		(SELECT COUNT(*) FROM photos p WHERE p.album_id = a.id) AS count,
		c.key AS cover_key, c.version AS cover_v, c.width AS cover_w, c.height AS cover_h
	FROM albums a
	LEFT JOIN photos c ON c.id = ${EFFECTIVE_COVER}
`;

function coverOf(row: ListingRow): ImageRef | null {
	return row.cover_key
		? { key: row.cover_key, v: row.cover_v ?? 1, w: row.cover_w ?? 0, h: row.cover_h ?? 0 }
		: null;
}

function toCard(row: ListingRow): AlbumCardData {
	return {
		id: row.id,
		slug: row.slug,
		title: row.title,
		count: row.count,
		date: row.album_date,
		locked: !!row.password_hash,
		cover: coverOf(row)
	};
}

function sortByDate(a: ListingRow, b: ListingRow) {
	const da = a.album_date ?? a.created_at;
	const db = b.album_date ?? b.created_at;
	return db.localeCompare(da);
}

/** The albums listed on the homepage, newest first, leaving out the featured one shown above them. */
export async function listHomeAlbums(): Promise<AlbumCardData[]> {
	const featuredId = getSettings().featuredAlbumId;
	const rows = await all<ListingRow>(`${LISTING_SQL} WHERE a.is_public = 1 AND a.show_on_home = 1`);
	const cards = rows
		.filter((row) => !isExpired(row.expires_at) && row.id !== featuredId)
		.sort(sortByDate)
		.map(toCard)
		// Don't reveal how many photos a password-protected album holds.
		.map((card) => (card.locked ? { ...card, count: null } : card));
	// Covers show even on locked albums (as the media route allows).
	const shown = cards.flatMap((card) => (card.cover ? [{ ...card, cover: card.cover }] : []));
	const covers = await withImageUrls(
		shown.map((card) => card.cover),
		// Expired albums were left out above.
		(_, index) => openImages({ isPublic: true, locked: shown[index].locked, expiresAt: null })
	);
	let next = 0;
	return cards.map((card) => (card.cover ? { ...card, cover: covers[next++] } : card));
}

/** When the next public album expires, which is when the homepage may next change by itself. */
export async function nextAlbumExpiry(): Promise<string | null> {
	const row = await get<{ next: string | null }>(
		'SELECT MIN(expires_at) AS next FROM albums WHERE is_public = 1 AND expires_at > ?',
		new Date().toISOString()
	);
	return row?.next ?? null;
}

/** The album chosen under Settings → Homepage, if it's public and hasn't expired. */
export async function getFeaturedAlbum(): Promise<Album | undefined> {
	const id = getSettings().featuredAlbumId;
	if (id === null) return undefined;
	const row = await get<AlbumRow>('SELECT * FROM albums WHERE id = ? AND is_public = 1', id);
	if (!row || isExpired(row.expires_at)) return undefined;
	return mapAlbum(row);
}

/**
 * Whether search engines may index an album: only ones a visitor can reach from the homepage (listed
 * there or featured), without a password, that haven't expired. Every other album, public or not,
 * is only for people who have its link, so it's sent with `noindex`.
 */
export function isIndexable(
	album: Pick<Album, 'id' | 'isPublic' | 'showOnHome' | 'passwordHash' | 'expiresAt'>
) {
	if (!album.isPublic || album.passwordHash || isExpired(album.expiresAt)) return false;
	return album.showOnHome || getSettings().featuredAlbumId === album.id;
}

/** The albums search engines may index (`isIndexable`), for the sitemap. */
export async function listIndexableAlbums(): Promise<
	{
		slug: string;
		updatedAt: string;
		coverKey: string | null;
	}[]
> {
	const featuredId = getSettings().featuredAlbumId ?? -1;
	const rows = await all<{
		slug: string;
		updated_at: string;
		expires_at: string | null;
		cover_key: string | null;
	}>(
		`SELECT a.slug, a.updated_at, a.expires_at, c.key AS cover_key FROM albums a
		 LEFT JOIN photos c ON c.id = ${EFFECTIVE_COVER}
		 WHERE a.is_public = 1 AND a.password_hash IS NULL AND (a.show_on_home = 1 OR a.id = ?)
		 ORDER BY a.updated_at DESC`,
		featuredId
	);
	return rows
		.filter((row) => !isExpired(row.expires_at))
		.map((row) => ({ slug: row.slug, updatedAt: row.updated_at, coverKey: row.cover_key }));
}

/** Albums that can be featured on the homepage (public ones), for the settings picker. */
export async function listFeaturableAlbums(): Promise<
	{
		id: number;
		title: string;
		expired: boolean;
		locked: boolean;
	}[]
> {
	return (
		await all<{
			id: number;
			title: string;
			expires_at: string | null;
			password_hash: string | null;
		}>(
			'SELECT id, title, expires_at, password_hash FROM albums WHERE is_public = 1 ORDER BY created_at DESC'
		)
	).map((row) => ({
		id: row.id,
		title: row.title,
		expired: isExpired(row.expires_at),
		locked: !!row.password_hash
	}));
}

interface AdminAlbumRow extends AlbumCardData {
	count: number;
	isPublic: boolean;
	showOnHome: boolean;
	isFeatured: boolean;
	expired: boolean;
	expiresAt: string | null;
	createdAt: string;
	views: number;
	photoDownloads: number;
	albumDownloads: number;
}

export async function listAdminAlbums(): Promise<AdminAlbumRow[]> {
	const featuredId = getSettings().featuredAlbumId;
	const rows = await all<ListingRow>(`${LISTING_SQL} ORDER BY a.created_at DESC`);
	return rows.map((row) => ({
		...toCard(row),
		count: row.count,
		isPublic: !!row.is_public,
		showOnHome: !!row.show_on_home,
		isFeatured: row.id === featuredId,
		expired: isExpired(row.expires_at),
		expiresAt: row.expires_at,
		createdAt: row.created_at,
		views: row.views,
		photoDownloads: row.photo_downloads,
		albumDownloads: row.album_downloads
	}));
}

export async function getStats() {
	const albums = (await get<{ n: number; views: number; pd: number; ad: number }>(
		`SELECT COUNT(*) AS n, COALESCE(SUM(views), 0) AS views, COALESCE(SUM(photo_downloads), 0) AS pd,
			COALESCE(SUM(album_downloads), 0) AS ad FROM albums`
	))!;
	const photos = (await get<{ n: number; bytes: number }>(
		'SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM photos'
	))!;
	return {
		albums: albums.n,
		photos: photos.n,
		bytes: photos.bytes,
		views: albums.views,
		photoDownloads: albums.pd,
		albumDownloads: albums.ad
	};
}

export async function albumPhotoCount(albumId: number) {
	return (await get<{ n: number }>('SELECT COUNT(*) AS n FROM photos WHERE album_id = ?', albumId))!
		.n;
}

export async function albumPhotoStats(albumId: number) {
	return (await get<{ count: number; bytes: number }>(
		'SELECT COUNT(*) AS count, COALESCE(SUM(size), 0) AS bytes FROM photos WHERE album_id = ?',
		albumId
	))!;
}
