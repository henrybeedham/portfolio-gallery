import { claim } from './ephemeral.js';
import { featureOn } from './settings.js';
import type { RequestEvent } from '@sveltejs/kit';
import { all, placeholders, run, transaction } from './db.js';
import { clientIp } from './ratelimit.js';
import type { Album } from './albums.js';
import { notify, notifyPhotoDownload } from './discord.js';
import type { PhotoRow } from './photos.js';
import { addDays, todayIso } from '#lib/utils.js';

type DailyColumn = 'views' | 'photo_downloads' | 'album_downloads' | 'downloaders';

/** Adds to today's row for the album, for the charts on the analytics page. */
async function bumpDaily(albumId: number, column: DailyColumn, amount = 1) {
	await run(
		`INSERT INTO album_daily_stats (album_id, day, ${column}) VALUES (?, ?, ?)
		 ON CONFLICT (album_id, day)
		 DO UPDATE SET ${column} = album_daily_stats.${column} + excluded.${column}`,
		albumId,
		todayIso(),
		amount
	);
}

const BOT_PATTERN =
	/bot|crawl|spider|slurp|facebookexternalhit|preview|embed|whatsapp|telegram|discord|slack|curl|wget|python|headless/i;

/** Who's visiting, as far as counting needs: no cookies, and nothing here is stored. */
export interface Visit {
	/** The client's IP address, kept in memory only, to count a visitor once per half hour. */
	ip: string;
	userAgent: string | null;
	/** The page's own referrer (`document.referrer`), sent by the page. */
	referrer?: string | null;
	/** A `utm_source` or `ref` from the page's address, which wins over the referrer. */
	tag?: string | null;
	/** This site's host, so links from its own pages count as “site”. */
	host: string;
}

/** The visit behind a request; the page's referrer and tag come from the beacon's body. */
export function visitOf(
	event: Pick<RequestEvent, 'request' | 'url' | 'getClientAddress'>,
	body: { referrer?: unknown; tag?: unknown } = {}
): Visit {
	return {
		ip: clientIp(event),
		userAgent: event.request.headers.get('user-agent'),
		referrer: typeof body.referrer === 'string' ? body.referrer.slice(0, 500) : null,
		tag: typeof body.tag === 'string' ? body.tag : null,
		host: event.url.host
	};
}

const WINDOW = 30 * 60 * 1000;

/** True the first time `key` is seen in half an hour (in memory, or shared on serverless). */
function firstInWindow(key: string) {
	return claim(`seen:${key}`, WINDOW);
}

const visitorKey = (visit: Pick<Visit, 'ip' | 'userAgent'>) =>
	`${visit.ip}:${visit.userAgent?.length ?? 0}`;

const isBot = (userAgent: string | null) => !userAgent || BOT_PATTERN.test(userAgent);

/* ----------------------------------------------------------- source, device */

/** Referring hosts grouped into the places a photographer's links get shared. */
const SOURCES: [RegExp, string][] = [
	[/(^|\.)instagram\.com$/, 'instagram'],
	[/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/, 'facebook'],
	[/(^|\.)(whatsapp\.com|wa\.me)$/, 'whatsapp'],
	[/(^|\.)(t\.co|twitter\.com|x\.com)$/, 'x'],
	[/(^|\.)linkedin\.com$|(^|\.)lnkd\.in$/, 'linkedin'],
	[/(^|\.)tiktok\.com$/, 'tiktok'],
	[/(^|\.)(threads\.net|threads\.com|bsky\.app)$/, 'threads'],
	[
		/^(mail\.google\.com|outlook\.(live|office|office365)\.com|mail\.yahoo\.com|mail\.proton\.me|.*\.mail\.icloud\.com)$/,
		'email'
	],
	[
		/(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com|search\.yahoo\.com|ecosia\.org|baidu\.com|yandex\.[a-z]+|search\.brave\.com|startpage\.com|kagi\.com)$/,
		'search'
	]
];

/** Where a visit came from: a known source, “site” (this site's own pages), “direct” or a host. */
export function visitSource(visit: Pick<Visit, 'referrer' | 'tag' | 'host'>): string {
	const tag = visit.tag
		?.toLowerCase()
		.replace(/[^a-z0-9.-]/g, '')
		.slice(0, 40);
	if (tag) {
		for (const [pattern, name] of SOURCES) if (pattern.test(tag) || tag === name) return name;
		if (/^(ig|insta)$/.test(tag)) return 'instagram';
		if (/^(fb)$/.test(tag)) return 'facebook';
		if (/^(wa)$/.test(tag)) return 'whatsapp';
		if (/^(mail|newsletter)$/.test(tag)) return 'email';
		return tag;
	}
	let host = '';
	try {
		host = visit.referrer ? new URL(visit.referrer).hostname.toLowerCase() : '';
	} catch {
		host = '';
	}
	if (!host) return 'direct';
	if (host === visit.host.split(':')[0].toLowerCase()) return 'site';
	host = host.replace(/^(www|m|l|lm)\./, '');
	for (const [pattern, name] of SOURCES) if (pattern.test(host)) return name;
	return host.slice(0, 60);
}

/** Phone, tablet or computer. iPads asking for desktop sites (the default) count as computers. */
export function visitDevice(userAgent: string | null): 'phone' | 'tablet' | 'computer' {
	const ua = userAgent ?? '';
	if (/iPad|Tablet|PlayBook|Silk|Kindle|Android(?!.*Mobile)/i.test(ua)) return 'tablet';
	if (/Mobi|iPhone|iPod|Android|Windows Phone/i.test(ua)) return 'phone';
	return 'computer';
}

async function bumpTraffic(albumId: number, dimension: 'source' | 'device', value: string) {
	await run(
		`INSERT INTO traffic_daily (album_id, day, dimension, value, views) VALUES (?, ?, ?, ?, 1)
		 ON CONFLICT (album_id, day, dimension, value)
		 DO UPDATE SET views = traffic_daily.views + 1`,
		albumId,
		todayIso(),
		dimension,
		value
	);
}

/* ------------------------------------------------------------------ counting */

/**
 * Counts a page view, ignoring bots and repeat views from the same visitor within 30 minutes.
 * `album` null is the homepage.
 */
export async function recordView(album: Album | null, visit: Visit) {
	if (isBot(visit.userAgent)) return;
	const albumId = album?.id ?? 0;
	if (!(await firstInWindow(`view:${albumId}:${visitorKey(visit)}`))) return;
	await transaction(async () => {
		if (album) {
			await run(
				`UPDATE albums SET views = views + 1,
					first_viewed_at = COALESCE(first_viewed_at, iso_now())
				 WHERE id = ?`,
				album.id
			);
			await bumpDaily(album.id, 'views');
		}
		// Where visits come from and on what device are only kept while Analytics is on.
		if (featureOn('analytics')) {
			await bumpTraffic(albumId, 'source', visitSource(visit));
			await bumpTraffic(albumId, 'device', visitDevice(visit.userAgent));
		}
	});
}

/** A photo shown in the viewer for a moment, once per visitor per half hour. */
export async function recordPhotoOpen(album: Album, photoId: number, visit: Visit) {
	if (isBot(visit.userAgent)) return;
	if (!(await firstInWindow(`open:${photoId}:${visitorKey(visit)}`))) return;
	await run('UPDATE photos SET opens = opens + 1 WHERE id = ? AND album_id = ?', photoId, album.id);
}

/** Notes a visit that downloaded something, for the share of visits that download. */
async function noteDownloader(album: Album, visit: Visit | undefined) {
	await run(
		`UPDATE albums SET first_download_at = COALESCE(first_download_at, iso_now())
		 WHERE id = ?`,
		album.id
	);
	if (visit && (await firstInWindow(`download:${album.id}:${visitorKey(visit)}`))) {
		await bumpDaily(album.id, 'downloaders');
	}
}

export async function recordPhotoDownload(
	album: Album,
	photo: PhotoRow,
	origin: string,
	visit?: Visit
) {
	await transaction(async () => {
		await run('UPDATE photos SET downloads = downloads + 1 WHERE id = ?', photo.id);
		await run('UPDATE albums SET photo_downloads = photo_downloads + 1 WHERE id = ?', album.id);
		await bumpDaily(album.id, 'photo_downloads');
		await noteDownloader(album, visit);
	});
	await notifyPhotoDownload(
		{ id: album.id, title: album.title, url: `${origin}/${album.slug}` },
		photo.original_name
	);
}

/** `sectionTitle` is set when the photos are one of the album's sections. */
export async function recordZipDownload(
	album: Album,
	photoIds: number[] | null,
	origin: string,
	sectionTitle?: string,
	visit?: Visit
) {
	if (photoIds === null) {
		await transaction(async () => {
			await run('UPDATE albums SET album_downloads = album_downloads + 1 WHERE id = ?', album.id);
			await bumpDaily(album.id, 'album_downloads');
			await noteDownloader(album, visit);
		});
		notify('albumDownload', {
			title: 'Full album downloaded',
			description: `**${album.title}** was downloaded as a ZIP archive.`,
			url: `${origin}/${album.slug}`
		});
		return;
	}
	if (!photoIds.length) return;
	await transaction(async () => {
		await run(
			`UPDATE photos SET downloads = downloads + 1 WHERE album_id = ? AND id IN (${placeholders(photoIds.length)})`,
			album.id,
			...photoIds
		);
		await run(
			'UPDATE albums SET photo_downloads = photo_downloads + ? WHERE id = ?',
			photoIds.length,
			album.id
		);
		await bumpDaily(album.id, 'photo_downloads', photoIds.length);
		await noteDownloader(album, visit);
	});
	const s = photoIds.length === 1 ? '' : 's';
	notify(
		sectionTitle ? 'sectionDownload' : 'selectionDownload',
		sectionTitle
			? {
					title: `Section downloaded (${photoIds.length} photo${s})`,
					description: `**${album.title}** — “${sectionTitle}” downloaded as a ZIP archive.`,
					url: `${origin}/${album.slug}`
				}
			: {
					title: `${photoIds.length} selected photo${s} downloaded`,
					description: `**${album.title}** — selection downloaded as a ZIP archive.`,
					url: `${origin}/${album.slug}`
				}
	);
}

export async function clearAnalytics(albumId: number) {
	await transaction(async () => {
		await run(
			`UPDATE albums SET views = 0, photo_downloads = 0, album_downloads = 0,
				first_viewed_at = NULL, first_download_at = NULL
			 WHERE id = ?`,
			albumId
		);
		await run('UPDATE photos SET downloads = 0, opens = 0 WHERE album_id = ?', albumId);
		await run('DELETE FROM album_daily_stats WHERE album_id = ?', albumId);
		await run('DELETE FROM traffic_daily WHERE album_id = ?', albumId);
	});
}

export interface AlbumDay {
	day: string;
	views: number;
	downloads: number;
}

/**
 * One album's views and downloads (photos and whole-album ZIPs together) for each of the last
 * `days` days, or since it was created if that's sooner. Days without activity are zeros.
 */
export async function albumDailyActivity(
	album: Pick<Album, 'id' | 'createdAt'>,
	days = 90
): Promise<AlbumDay[]> {
	const today = todayIso();
	const created = album.createdAt.slice(0, 10);
	const earliest = addDays(today, -(days - 1));
	const from = created > earliest ? created : earliest;
	const rows = await all<{ day: string; views: number; downloads: number }>(
		`SELECT day, views, photo_downloads + album_downloads AS downloads
		 FROM album_daily_stats WHERE album_id = ? AND day BETWEEN ? AND ?`,
		album.id,
		from,
		today
	);
	const byDay = new Map(rows.map((row) => [row.day, row]));
	const out: AlbumDay[] = [];
	for (let day = from; day <= today; day = addDays(day, 1)) {
		const row = byDay.get(day);
		out.push({ day, views: row?.views ?? 0, downloads: row?.downloads ?? 0 });
	}
	return out;
}
