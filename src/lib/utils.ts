import type { ImageRef, SortOrder, ViewQuery } from './types.js';

export function slugify(input: string): string {
	return input
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/&/g, ' and ')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 80);
}

/**
 * The grid thumbnails, smallest first: each keeps its short edge at `short` (so it stays sharp
 * cropped square) and its long edge within `long`. `images.ts` makes them and `thumbSrcset`
 * describes them, so the browser picks the smallest that fills a tile at the screen's density.
 */
export const THUMBNAILS = {
	tiny: { short: 240, long: 540 },
	small: { short: 480, long: 1080 },
	thumb: { short: 720, long: 1600 }
} as const;

export type Thumbnail = keyof typeof THUMBNAILS;

export function thumbnailSize(width: number, height: number, variant: Thumbnail) {
	const { short, long } = THUMBNAILS[variant];
	const scale = Math.min(1, short / Math.min(width, height), long / Math.max(width, height));
	return {
		width: Math.max(1, Math.round(width * scale)),
		height: Math.max(1, Math.round(height * scale))
	};
}

export function mediaUrl(image: ImageRef, variant: Thumbnail | 'medium' | 'preview' | 'original') {
	return `/media/${image.key}/${variant}?v=${image.v}`;
}

/**
 * A `srcset` of the thumbnails, plus the medium size when `medium` is set (for the viewer). A size
 * the photo is too small to need is left out.
 *
 * With `crop`, for photos cropped to fill a square tile, each size is described by its short edge
 * rather than its width, since that's the side that has to fill the tile: a landscape thumbnail
 * wide enough for the tile could otherwise be picked even though it's too short for it.
 */
export function thumbSrcset(
	image: ImageRef,
	{ medium = false, crop = false } = {}
): string | undefined {
	if (!image.w || !image.h) return undefined;
	const entries: string[] = [];
	let widest = 0;
	const describe = (size: { width: number; height: number }) =>
		crop ? Math.min(size.width, size.height) : size.width;
	for (const variant of Object.keys(THUMBNAILS) as Thumbnail[]) {
		const width = describe(thumbnailSize(image.w, image.h, variant));
		if (width <= widest) continue;
		widest = width;
		entries.push(`${mediaUrl(image, variant)} ${width}w`);
	}
	if (medium) {
		const scale = Math.min(1, 2048 / Math.max(image.w, image.h));
		const width = describe({ width: image.w * scale, height: image.h * scale });
		if (Math.round(width) > widest)
			entries.push(`${mediaUrl(image, 'medium')} ${Math.round(width)}w`);
	}
	return entries.join(', ');
}

/**
 * A CSS `url()` that draws a photo's tiny placeholder as a smooth blur at any size.
 *
 * Stretching the 16px image directly shows its pixel grid. Wrapping it in an SVG lets the browser
 * blur it at the size it's drawn: the Gaussian blur softens it, and making every pixel fully
 * opaque again (the colours are unpremultiplied, so they keep their hue) stops the edges fading.
 */
export function blurredPlaceholder(dataUrl: string, w = 3, h = 2) {
	const width = 100;
	const height = Math.round((100 * (h || 2)) / (w || 3)) || 66;
	const svg =
		`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${width} ${height}' preserveAspectRatio='none'>` +
		`<filter id='b' color-interpolation-filters='sRGB'>` +
		`<feGaussianBlur stdDeviation='6'/>` +
		`<feComponentTransfer><feFuncA type='discrete' tableValues='1 1'/></feComponentTransfer>` +
		`</filter>` +
		`<image filter='url(#b)' width='100%' height='100%' preserveAspectRatio='none' href='${dataUrl}'/>` +
		`</svg>`;
	return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

export function downloadUrl(image: ImageRef) {
	return `/media/${image.key}/original?download=1`;
}

/** 42 → “0:42”, 3725 → “1:02:05”. */
export function formatDuration(seconds: number | null | undefined): string {
	if (!seconds || !Number.isFinite(seconds)) return '';
	const total = Math.round(seconds);
	const s = String(total % 60).padStart(2, '0');
	const m = Math.floor(total / 60) % 60;
	const h = Math.floor(total / 3600);
	return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export function formatBytes(bytes: number): string {
	if (!bytes) return '0 B';
	const units = ['B', 'KB', 'MB', 'GB', 'TB'];
	const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
	const value = bytes / 1024 ** exponent;
	return `${value >= 100 || exponent === 0 ? Math.round(value) : value.toFixed(1)} ${units[exponent]}`;
}

/** Formats a plain YYYY-MM-DD date without timezone shifting. */
export function formatDay(day: string | null | undefined): string {
	if (!day) return '';
	const [y, m, d] = day.slice(0, 10).split('-').map(Number);
	if (!y || !m || !d) return day;
	return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', {
		day: 'numeric',
		month: 'long',
		year: 'numeric',
		timeZone: 'UTC'
	});
}

export function formatDateTime(iso: string | null | undefined): string {
	if (!iso) return '';
	const date = new Date(iso);
	if (isNaN(date.getTime())) return iso;
	return date.toLocaleString('en-GB', {
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		hour: '2-digit',
		minute: '2-digit'
	});
}

export function isExpired(expiresAt: string | null | undefined, now = Date.now()) {
	return !!expiresAt && new Date(expiresAt).getTime() <= now;
}

/** A short countdown label when an expiry date is within the next 30 days. */
export function expiryLabel(expiresAt: string | null | undefined, now = Date.now()): string | null {
	if (!expiresAt) return null;
	const remaining = new Date(expiresAt).getTime() - now;
	if (remaining <= 0) return 'Expired';
	const hours = remaining / 36e5;
	if (hours > 24 * 30) return null;
	if (hours < 1) return 'Expires in less than an hour';
	if (hours < 48)
		return `Expires in ${Math.round(hours)} hour${Math.round(hours) === 1 ? '' : 's'}`;
	const days = Math.round(hours / 24);
	return `Expires in ${days} days`;
}

export interface ExpiryNotice {
	/** “Friday 8 January”, with the year when it isn't this year, and the time in the last 48 hours. */
	until: string;
	/** “30 days left”, “5 hours left”, or null once expired. */
	left: string | null;
	/** In the final week, or already expired. */
	soon: boolean;
	expired: boolean;
}

/** The expiry date and time left, for showing to visitors. Dates are in the viewer's time zone. */
export function expiryNotice(
	expiresAt: string | null | undefined,
	now = Date.now()
): ExpiryNotice | null {
	if (!expiresAt) return null;
	const date = new Date(expiresAt);
	if (isNaN(date.getTime())) return null;
	const hours = (date.getTime() - now) / 36e5;
	const options: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' };
	if (date.getFullYear() !== new Date(now).getFullYear()) options.year = 'numeric';
	if (hours < 48) Object.assign(options, { hour: '2-digit', minute: '2-digit' });
	const until = date
		.toLocaleString('en-GB', options)
		.replace(/^(\w+),/, '$1')
		.replace(/,? at /, ', ');
	if (hours <= 0) return { until, left: null, soon: true, expired: true };
	let left: string;
	if (hours < 1) left = 'Less than an hour left';
	else if (hours < 48) left = plural(Math.round(hours), 'hour') + ' left';
	else left = plural(Math.round(hours / 24), 'day') + ' left';
	return { until, left, soon: hours <= 24 * 7, expired: false };
}

export function plural(count: number, singular: string, pluralForm = singular + 's') {
	return `${count.toLocaleString('en-GB')} ${count === 1 ? singular : pluralForm}`;
}

/** Serialises the active tag/sort selection so it survives navigating between photos. */
export function viewQuery(
	view: ViewQuery,
	defaults: { sort: SortOrder },
	extra?: Record<string, string>
) {
	const params = new URLSearchParams();
	if (view.tag) params.set('tag', String(view.tag));
	if (view.sort !== defaults.sort) params.set('sort', view.sort);
	if (view.sort === 'random' && view.seed) params.set('seed', String(view.seed));
	for (const [key, value] of Object.entries(extra ?? {})) params.set(key, value);
	const query = params.toString();
	return query ? `?${query}` : '';
}

export function paragraphs(text: string): string[] {
	return text
		.split(/\n\s*\n/)
		.map((p) => p.trim())
		.filter(Boolean);
}

/** The footer line: `{year}` becomes the current year and `{title}` the site title. */
export function copyrightText(template: string, title = '') {
	return template
		.replace(/\{year\}/g, String(new Date().getFullYear()))
		.replace(/\{title\}/g, () => title);
}

/** Words that describe the business rather than name it, so they're left out of the initials. */
const GENERIC_WORDS = new Set(
	'and by co company films film gallery images imagery ltd media of photo photographer photographers photography photos portraits studio studios the weddings'.split(
		' '
	)
);

/**
 * Up to two initials for the site's monogram: “Jane Doe Photography” → “JD”. Accents are dropped,
 * and only A–Z and 0–9 are kept, which the monogram's typeface covers.
 */
export function siteInitials(title: string): string {
	const words = title
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.split(/[^A-Za-z0-9]+/)
		.filter(Boolean);
	const named = words.filter((word) => !GENERIC_WORDS.has(word.toLowerCase()));
	return (
		(named.length ? named : words)
			.slice(0, 2)
			.map((word) => word[0].toUpperCase())
			.join('') || 'G'
	);
}

/** Today's date as YYYY-MM-DD in the server's (or browser's) local timezone. */
export function todayIso(now = new Date()): string {
	const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
	return local.toISOString().slice(0, 10);
}

/** Adds days to a YYYY-MM-DD date. */
export function addDays(day: string, days: number): string {
	const [y, m, d] = day.split('-').map(Number);
	return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/**
 * When an invoice issued on `issueDate` is due: the shoot date if it's still ahead and you've asked
 * for that, otherwise after your payment terms.
 */
export function invoiceDueDate(
	issueDate: string,
	shootDay: string | null | undefined,
	terms: { dueOnShootDate: boolean; paymentTermsDays: number }
): string {
	return terms.dueOnShootDate && shootDay && shootDay >= issueDate
		? shootDay
		: addDays(issueDate, terms.paymentTermsDays);
}

/** Records imported from a job's “paid” tick can have no number. */
export function invoiceLabel(number: string): string {
	return number || 'No number';
}

export function isIsoDay(value: string): boolean {
	return /^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(Date.parse(value));
}

/** “4 Nov 2026” from YYYY-MM-DD. */
export function formatShortDay(day: string | null | undefined): string {
	if (!day) return '';
	const [y, m, d] = day.slice(0, 10).split('-').map(Number);
	if (!y || !m || !d) return day;
	return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', {
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		timeZone: 'UTC'
	});
}

/** A job's length in hours, from its naive local start and end. */
export function jobHours(
	startsAt: string | null | undefined,
	endsAt: string | null | undefined
): number | null {
	if (!startsAt || !endsAt) return null;
	const ms = Date.parse(`${endsAt}Z`) - Date.parse(`${startsAt}Z`);
	return ms > 0 ? Math.round((ms / 36e5) * 100) / 100 : null;
}

/**
 * When a job that starts at `startsAt` and lasts `hours` ends, as a naive local YYYY-MM-DDTHH:mm.
 * Null without a start time (a lone midnight counts as none) or for a day's hours or more.
 */
export function jobEndFromHours(startsAt: string | null | undefined, hours: number): string | null {
	if (!startsAt || !/T\d{2}:\d{2}$/.test(startsAt) || startsAt.endsWith('T00:00')) return null;
	const minutes = Math.round(hours * 60);
	if (minutes <= 0 || minutes >= 24 * 60) return null;
	return new Date(Date.parse(`${startsAt}Z`) + minutes * 60_000).toISOString().slice(0, 16);
}

/** The latest shoot date among an invoice's jobs, which its due date follows. */
export function lastShootDay(jobs: { startsAt: string | null }[]): string | undefined {
	return jobs
		.map((job) => job.startsAt?.slice(0, 10))
		.filter((day): day is string => !!day)
		.sort()
		.at(-1);
}

/** “Tue 8 Dec 2026” and “18:15” (or “18:15–23:00”) from naive local YYYY-MM-DDTHH:mm values. */
export function formatJobDate(
	startsAt: string | null | undefined,
	endsAt?: string | null
): { day: string; time: string } {
	if (!startsAt) return { day: '', time: '' };
	const [y, m, d] = startsAt.slice(0, 10).split('-').map(Number);
	if (!y || !m || !d) return { day: startsAt, time: '' };
	const day = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', {
		weekday: 'short',
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		timeZone: 'UTC'
	});
	const time = /T(\d{2}:\d{2})/.exec(startsAt)?.[1] ?? '';
	if (time && endsAt) return { day, time: `${time}–${endsAt.slice(11, 16)}` };
	return { day, time: time === '00:00' ? '' : time };
}

/** Lower-case and without accents, so “cafe” finds “Café”. */
function foldForSearch(text: string): string {
	return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** True when every word of `query` appears somewhere in `fields`. An empty query matches all. */
export function matchesSearch(query: string, ...fields: (string | null | undefined)[]): boolean {
	const words = foldForSearch(query).split(/\s+/).filter(Boolean);
	if (!words.length) return true;
	const haystack = foldForSearch(fields.filter(Boolean).join(' '));
	return words.every((word) => haystack.includes(word));
}
