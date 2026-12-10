/**
 * Who looks at the galleries and the portfolio, and what they do there: where visits come from and
 * on what device, the homepage's traffic and how much of it becomes enquiries, favourite photos,
 * and how quickly clients open and download a delivered gallery. Recorded by analytics.ts.
 */
import { all, get } from './db.js';
import type { Range } from './insights.js';
import { addDays, todayIso } from '#lib/utils.js';

const SOURCE_LABELS: Record<string, string> = {
	direct: 'Direct or an app',
	site: 'This site',
	search: 'Search engines',
	instagram: 'Instagram',
	facebook: 'Facebook',
	whatsapp: 'WhatsApp',
	x: 'X (Twitter)',
	linkedin: 'LinkedIn',
	tiktok: 'TikTok',
	threads: 'Threads or Bluesky',
	email: 'Email'
};

const DEVICE_LABELS: Record<string, string> = {
	phone: 'Phone',
	tablet: 'Tablet',
	computer: 'Computer'
};

export interface Share {
	key: string;
	label: string;
	value: number;
}

/** `album` is an album id, 0 for the homepage, or 'albums' for every album together. */
type Page = number | 'albums';

function breakdown(range: Pick<Range, 'from' | 'to'>, page: Page, dimension: 'source' | 'device') {
	const where = page === 'albums' ? 'album_id > 0' : 'album_id = ?';
	const params = page === 'albums' ? [] : [page];
	const rows = all<{ value: string; views: number }>(
		`SELECT value, SUM(views) AS views FROM traffic_daily
		 WHERE ${where} AND dimension = ? AND day BETWEEN ? AND ?
		 GROUP BY value ORDER BY views DESC, value`,
		...params,
		dimension,
		range.from,
		range.to
	);
	const labels = dimension === 'source' ? SOURCE_LABELS : DEVICE_LABELS;
	const list: Share[] = rows.map((row) => ({
		key: row.value,
		label: labels[row.value] ?? row.value,
		value: row.views
	}));
	if (dimension === 'device' || list.length <= 8) return list;
	const rest = list.slice(7);
	return [
		...list.slice(0, 7),
		{
			key: '__other',
			label: `${rest.length} other sites`,
			value: rest.reduce((sum, item) => sum + item.value, 0)
		}
	];
}

/** Where visits came from and on what device, for one album, the homepage or all albums. */
export function traffic(range: Pick<Range, 'from' | 'to'>, page: Page) {
	return { sources: breakdown(range, page, 'source'), devices: breakdown(range, page, 'device') };
}

/** When sources and devices began to be recorded, if they have. */
function trafficSince(): string | null {
	return get<{ first: string | null }>('SELECT MIN(day) AS first FROM traffic_daily')!.first;
}

/* ------------------------------------------------------------- portfolio */

/** Homepage views per month and how many enquiries came in, for the period. */
function portfolio(range: Range) {
	const views = get<{ n: number }>(
		`SELECT COALESCE(SUM(views), 0) AS n FROM traffic_daily
		 WHERE album_id = 0 AND dimension = 'device' AND day BETWEEN ? AND ?`,
		range.from,
		range.to
	)!.n;
	const enquiries = get<{ n: number }>(
		`SELECT COUNT(*) AS n FROM enquiries WHERE substr(created_at, 1, 10) BETWEEN ? AND ?`,
		range.from,
		range.to
	)!.n;
	const byMonth = all<{ month: string; views: number }>(
		`SELECT substr(day, 1, 7) AS month, SUM(views) AS views FROM traffic_daily
		 WHERE album_id = 0 AND dimension = 'device' AND day BETWEEN ? AND ?
		 GROUP BY month ORDER BY month`,
		range.from,
		range.to
	);
	const enquiriesByMonth = new Map(
		all<{ month: string; n: number }>(
			`SELECT substr(created_at, 1, 7) AS month, COUNT(*) AS n FROM enquiries
			 WHERE substr(created_at, 1, 10) BETWEEN ? AND ? GROUP BY month`,
			range.from,
			range.to
		).map((row) => [row.month, row.n])
	);
	return {
		views,
		enquiries,
		/** Enquiries per 100 homepage views, once there are views to divide by. */
		conversion: views ? Math.round((enquiries / views) * 1000) / 10 : null,
		months: byMonth.map((row) => ({
			month: row.month,
			views: row.views,
			enquiries: enquiriesByMonth.get(row.month) ?? 0
		})),
		...traffic(range, 0)
	};
}

/* -------------------------------------------------------- favourite photos */

export interface FavouritePhoto {
	id: number;
	key: string;
	/** The photo's version, for the thumbnail's address (`mediaUrl`). */
	v: number;
	name: string;
	albumId: number;
	albumTitle: string;
	opens: number;
	downloads: number;
}

/**
 * The photos opened in the viewer most, then downloaded most: all-time counts, since photos are
 * only counted as a total. `albumId` limits it to one album.
 */
export function favouritePhotos(limit = 12, albumId?: number): FavouritePhoto[] {
	return all<FavouritePhoto>(
		`SELECT p.id, p.key, p.version AS v, p.original_name AS name, a.id AS albumId, a.title AS albumTitle,
			p.opens, p.downloads
		 FROM photos p JOIN albums a ON a.id = p.album_id
		 WHERE (p.opens > 0 OR p.downloads > 0) ${albumId ? 'AND a.id = ?' : ''}
		 ORDER BY p.opens * 2 + p.downloads DESC, p.id
		 LIMIT ?`,
		...(albumId ? [albumId] : []),
		limit
	);
}

/* ---------------------------------------------------- delivery engagement */

const HOUR_MS = 36e5;

const hoursBetween = (from: string, to: string) => {
	// Days from before the columns existed have no time; they're read as midday.
	const parse = (value: string) => Date.parse(value.length === 10 ? `${value}T12:00:00Z` : value);
	return Math.max(0, (parse(to) - parse(from)) / HOUR_MS);
};

function median(values: number[]) {
	if (!values.length) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export interface UnopenedGallery {
	id: number;
	title: string;
	slug: string;
	publishedAt: string;
	expiresAt: string | null;
}

/**
 * Galleries published a few days ago (within the last two months) that nobody has opened yet, and
 * that are still available. For the dashboard's “Needs attention”.
 */
export function unopenedGalleries(waitDays = 3): UnopenedGallery[] {
	const today = todayIso();
	return all<UnopenedGallery>(
		`SELECT id, title, slug, published_at AS publishedAt, expires_at AS expiresAt FROM albums
		 WHERE is_public = 1 AND first_viewed_at IS NULL AND published_at IS NOT NULL
			AND substr(published_at, 1, 10) BETWEEN ? AND ?
			AND (expires_at IS NULL OR expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
		 ORDER BY published_at`,
		addDays(today, -60),
		addDays(today, -waitDays)
	);
}

/**
 * For galleries published in the period: how long until they were first opened and first
 * downloaded from, how many have been opened, and the share of visits that downloaded something.
 */
function delivery(range: Range) {
	const albums = all<{
		id: number;
		title: string;
		published: string;
		viewed: string | null;
		downloaded: string | null;
	}>(
		`SELECT id, title, published_at AS published, first_viewed_at AS viewed,
			first_download_at AS downloaded
		 FROM albums WHERE published_at IS NOT NULL AND substr(published_at, 1, 10) BETWEEN ? AND ?`,
		range.from,
		range.to
	);
	const toView = albums
		.filter((album) => album.viewed)
		.map((album) => hoursBetween(album.published, album.viewed!));
	const toDownload = albums
		.filter((album) => album.downloaded)
		.map((album) => hoursBetween(album.published, album.downloaded!));
	const visits = get<{ views: number; downloaders: number }>(
		`SELECT COALESCE(SUM(views), 0) AS views, COALESCE(SUM(downloaders), 0) AS downloaders
		 FROM album_daily_stats WHERE day BETWEEN ? AND ?`,
		range.from,
		range.to
	)!;
	const round = (value: number | null) => (value === null ? null : Math.round(value * 10) / 10);
	return {
		published: albums.length,
		opened: toView.length,
		downloadedFrom: toDownload.length,
		/** Median hours from publishing to the first view, and to the first download. */
		hoursToView: round(median(toView)),
		hoursToDownload: round(median(toDownload)),
		/** Percentage of visits (a visitor's half hour) that downloaded something. */
		downloadRate:
			visits.views && visits.downloaders
				? Math.round((Math.min(visits.downloaders, visits.views) / visits.views) * 1000) / 10
				: null,
		/** Downloads only began to be tied to visits with these analytics. */
		downloadRateSince: get<{ first: string | null }>(
			'SELECT MIN(day) AS first FROM album_daily_stats WHERE downloaders > 0'
		)!.first,
		unopened: unopenedGalleries()
	};
}

/** One album's publishing and first visits, sources and devices (all time) and favourite photos. */
export function albumAudience(albumId: number) {
	const row = get<{ published: string | null; viewed: string | null; downloaded: string | null }>(
		`SELECT published_at AS published, first_viewed_at AS viewed, first_download_at AS downloaded
		 FROM albums WHERE id = ?`,
		albumId
	);
	const all = { from: '0000-01-01', to: '9999-12-31' };
	const after = (when: string | null | undefined) =>
		row?.published && when ? Math.round(hoursBetween(row.published, when) * 10) / 10 : null;
	return {
		publishedAt: row?.published ?? null,
		firstViewedAt: row?.viewed ?? null,
		firstDownloadAt: row?.downloaded ?? null,
		hoursToView: after(row?.viewed),
		hoursToDownload: after(row?.downloaded),
		...traffic(all, albumId),
		favourites: favouritePhotos(6, albumId)
	};
}

/** Everything on the analytics page about visitors, for the period. */
export function audience(range: Range) {
	return {
		trafficSince: trafficSince(),
		galleries: traffic(range, 'albums'),
		portfolio: portfolio(range),
		delivery: delivery(range),
		favourites: favouritePhotos(12)
	};
}
