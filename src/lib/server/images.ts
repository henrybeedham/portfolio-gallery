import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import type { Sharp } from 'sharp';
import { paths } from './config.js';
import { serverless } from './runtime.js';
import { keys, photoKeys, storage, type Variant } from './storage/index.js';
import { thumbnailSize, type Thumbnail } from '#lib/utils.js';

let sharpLoading: Promise<typeof import('sharp').default> | undefined;

/**
 * sharp, loaded the first time an image is processed. Its native library is slow to load, and most
 * requests (pages, and on serverless hosting each cold start) never need it.
 */
export function loadSharp() {
	return (sharpLoading ??= import('sharp').then(({ default: sharp }) => {
		sharp.cache(false);
		return sharp;
	}));
}

const SUPPORTED_TYPES: Record<string, string> = {
	'image/jpeg': 'jpg',
	'image/png': 'png',
	'image/webp': 'webp',
	'image/gif': 'gif'
};

const EXTENSION_TYPES: Record<string, string> = {
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	png: 'image/png',
	webp: 'image/webp',
	gif: 'image/gif',
	mp4: 'video/mp4',
	m4v: 'video/mp4',
	mov: 'video/quicktime',
	webm: 'video/webm'
};

/** The type a file's name suggests, for listing importable photos and videos. */
export function typeFromFilename(name: string): string | null {
	const ext = path.extname(name).slice(1).toLowerCase();
	return EXTENSION_TYPES[ext] ?? null;
}

const FORMAT_TYPES: Record<string, string> = {
	jpeg: 'image/jpeg',
	png: 'image/png',
	webp: 'image/webp',
	gif: 'image/gif'
};

/** Detects the real image type from the file contents, ignoring the claimed extension. Photos only. */
export async function detectType(
	file: string | Buffer
): Promise<{ mime: string; ext: string } | null> {
	try {
		const meta = await (await loadSharp())(file, { failOn: 'none' }).metadata();
		const mime = meta.format ? FORMAT_TYPES[meta.format] : undefined;
		return mime ? { mime, ext: SUPPORTED_TYPES[mime] } : null;
	} catch {
		return null;
	}
}

/** The smaller grid thumbnails, which installs from before they existed make in the background. */
const SMALL_THUMBNAILS = ['tiny', 'small'] as const;

export function newKey() {
	return crypto.randomBytes(12).toString('base64url');
}

/** Limits how many images are processed by sharp at the same time. */
class Limiter {
	private active = 0;
	private queue: (() => void)[] = [];
	constructor(private readonly max: number) {}

	async run<T>(task: () => Promise<T>): Promise<T> {
		if (this.active >= this.max) await new Promise<void>((resolve) => this.queue.push(resolve));
		this.active++;
		try {
			return await task();
		} finally {
			this.active--;
			this.queue.shift()?.();
		}
	}
}

export const processing = new Limiter(Math.max(1, Math.min(4, os.availableParallelism() - 1)));

export async function orientedSize(source: string | Buffer) {
	const meta = await (await loadSharp())(source, { failOn: 'none' }).metadata();
	const swap = (meta.orientation ?? 1) >= 5;
	const width = (swap ? meta.height : meta.width) ?? 0;
	const height = (swap ? meta.width : meta.height) ?? 0;
	return { width, height };
}

/**
 * The smaller thumbnails are only ever looked at small, so they're compressed harder (and more
 * slowly, which costs little at these sizes) than the 720px one.
 */
function encodeThumbnail(image: Sharp, variant: Thumbnail) {
	return variant === 'thumb'
		? image.webp({ quality: 80, effort: 4 })
		: image.webp({ quality: 74, effort: 6 });
}

/** The longest side of a placeholder, which the browser stretches into a soft blur. */
const PLACEHOLDER_SIZE = 16;

/** A tiny WebP of a thumbnail, as a data URL, shown while the thumbnail loads (placeholders.ts). */
export async function placeholderFrom(thumbnail: Buffer): Promise<string> {
	const buffer = await (
		await loadSharp()
	)(thumbnail, { failOn: 'none' })
		.resize(PLACEHOLDER_SIZE, PLACEHOLDER_SIZE, { fit: 'inside' })
		.webp({ quality: 40 })
		.toBuffer();
	return `data:image/webp;base64,${buffer.toString('base64')}`;
}

/**
 * Thumbnails from a photo, or from a video's poster frame, saved to the storage. Also returns the
 * photo's size and its blurred placeholder.
 */
export async function generateVariants(source: string | Buffer, key: string) {
	return processing.run(async () => {
		const { width, height } = await orientedSize(source);
		if (!width || !height) throw new Error('Could not read image dimensions');

		const base = (await loadSharp())(source, { failOn: 'none' }).autoOrient();
		const thumbnails = await Promise.all(
			(['thumb', ...SMALL_THUMBNAILS] as const).map(async (variant) => {
				const size = thumbnailSize(width, height, variant);
				const data = await encodeThumbnail(
					base.clone().resize(size.width, size.height, { fit: 'fill' }),
					variant
				).toBuffer();
				return { variant, data };
			})
		);
		const medium = await base
			.clone()
			.resize(2048, 2048, { fit: 'inside', withoutEnlargement: true })
			.webp({ quality: 84, effort: 4 })
			.toBuffer();

		const store = storage();
		await Promise.all([
			...thumbnails.map(({ variant, data }) =>
				store.put(keys.variant(key, variant), data, { contentType: 'image/webp' })
			),
			store.put(keys.variant(key, 'medium'), medium, { contentType: 'image/webp' })
		]);
		const placeholder = await placeholderFrom(thumbnails[0].data).catch(() => null);
		return { width, height, placeholder };
	});
}

const making = new Map<string, Promise<boolean>>();

/**
 * Makes a photo's smaller thumbnails if they're missing, from its medium size (already upright),
 * for photos added before they existed. Resolves false if it couldn't.
 */
export function ensureSmallThumbnails(key: string, width: number, height: number) {
	let pending = making.get(key);
	if (!pending) {
		pending = makeSmallThumbnails(key, width, height).finally(() => making.delete(key));
		making.set(key, pending);
	}
	return pending;
}

async function makeSmallThumbnails(key: string, width: number, height: number) {
	const store = storage();
	const missing: Thumbnail[] = [];
	for (const variant of SMALL_THUMBNAILS) {
		if (!(await store.stat(keys.variant(key, variant)))) missing.push(variant);
	}
	if (!missing.length) return true;
	if (!width || !height) return false;
	const source = await store.read(keys.variant(key, 'medium'));
	if (!source) return false;
	try {
		await processing.run(async () => {
			const base = (await loadSharp())(source, { failOn: 'none' });
			await Promise.all(
				missing.map(async (variant) => {
					const size = thumbnailSize(width, height, variant);
					const data = await encodeThumbnail(
						base.clone().resize(size.width, size.height, { fit: 'fill' }),
						variant
					).toBuffer();
					await store.put(keys.variant(key, variant), data, { contentType: 'image/webp' });
				})
			);
		});
		return true;
	} catch (error) {
		console.warn(`[gallery] Couldn't make the small thumbnails for ${key}:`, error);
		return false;
	}
}

interface PhotoMetadata {
	takenAt: string | null;
	/** The caption (Lightroom's “Caption”), used as the photo's alt text. */
	caption: string | null;
	/** Keywords from Lightroom and similar tools, which become album tags. */
	keywords: string[];
}

function exifDate(value: unknown): string | null {
	if (value instanceof Date && !isNaN(value.getTime())) {
		return value.toISOString().slice(0, 19);
	}
	if (typeof value !== 'string') return null;
	const match = /^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(value.trim());
	if (!match || match[1] === '0000') return null;
	const [, y, m, d, hh, mm, ss] = match;
	return `${y}-${m}-${d}T${hh}:${mm}:${ss}`;
}

/** The longest tag name, matching what the admin UI allows. */
const MAX_KEYWORD_LENGTH = 60;

function decodeXml(value: string) {
	return value.replace(
		/&(?:#(\d+)|#x([\da-f]+)|(amp|lt|gt|quot|apos));/gi,
		(entity, dec, hex, name) => {
			if (dec || hex) {
				const code = parseInt(dec ?? hex, dec ? 10 : 16);
				return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
			}
			return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[name.toLowerCase() as 'amp'];
		}
	);
}

/**
 * The `dc:subject` keywords in an XMP packet. Lightroom writes these according to each keyword's
 * export settings (parent keywords included only when it is set to export them). They're read from
 * the raw XML because exifr turns a lone keyword into a string, numeric ones into numbers and
 * leaves entities like `&amp;` encoded.
 */
function xmpKeywords(xmp: unknown): string[] {
	if (typeof xmp !== 'string') return [];
	const subject = /<dc:subject(?:\s[^>]*)?>([\s\S]*?)<\/dc:subject>/.exec(xmp);
	if (!subject) return [];
	return [...subject[1].matchAll(/<rdf:li(?:\s[^>]*)?>([^<]*)<\/rdf:li>/g)].map((match) =>
		decodeXml(match[1])
	);
}

/** The default-language `dc:description` in an XMP packet, which is where Lightroom puts captions. */
function xmpCaption(xmp: unknown): string | null {
	if (typeof xmp !== 'string') return null;
	const description = /<dc:description(?:\s[^>]*)?>([\s\S]*?)<\/dc:description>/.exec(xmp);
	if (!description) return null;
	const items = [...description[1].matchAll(/<rdf:li(\s[^>]*)?>([^<]*)<\/rdf:li>/g)];
	const item = items.find((match) => /x-default/.test(match[1] ?? '')) ?? items[0];
	return item ? decodeXml(item[2]) : null;
}

/** The longest caption kept. */
const MAX_CAPTION_LENGTH = 500;

/** The first caption that has any text, tidied to one line. */
export function cleanCaption(...values: unknown[]): string | null {
	for (const value of values) {
		if (typeof value !== 'string') continue;
		const text = value.replace(/[\0\s]+/g, ' ').trim();
		if (text) return text.slice(0, MAX_CAPTION_LENGTH);
	}
	return null;
}

/**
 * IPTC keywords, for files whose XMP has none. exifr decodes them as Latin-1, but Lightroom and most
 * current tools write UTF-8, so they're re-read as UTF-8 when the bytes allow it.
 */
function iptcKeywords(value: unknown): string[] {
	const list = Array.isArray(value) ? value : [value];
	return list
		.filter((item) => typeof item === 'string' || typeof item === 'number')
		.map((item) => {
			const latin1 = String(item);
			const utf8 = Buffer.from(latin1, 'latin1').toString('utf8');
			return utf8.includes('\uFFFD') ? latin1 : utf8;
		});
}

/** Trims, drops empty and over-long keywords, and removes case-insensitive duplicates. */
export function cleanKeywords(keywords: string[]): string[] {
	const seen = new Set<string>();
	const result: string[] = [];
	for (const keyword of keywords) {
		const name = keyword.replace(/[\0\s]+/g, ' ').trim();
		const folded = name.toLowerCase();
		if (!name || name.length > MAX_KEYWORD_LENGTH || seen.has(folded)) continue;
		seen.add(folded);
		result.push(name);
	}
	return result;
}

/**
 * Reads the bytes exifr needs. JPEG EXIF lives in the first 64 KB; other formats may store it
 * near the end, so they're read whole. (Passing a path to exifr leaks a file handle, which
 * crashes recent Node versions when it is garbage collected.)
 */
async function metadataBytes(source: string | Buffer): Promise<Buffer> {
	if (Buffer.isBuffer(source)) return source;
	const handle = await fsp.open(source, 'r');
	try {
		const { size } = await handle.stat();
		const header = Buffer.alloc(Math.min(size, 12));
		await handle.read(header, 0, header.length, 0);
		const isJpeg = header[0] === 0xff && header[1] === 0xd8;
		const length = isJpeg ? Math.min(size, 512 * 1024) : Math.min(size, 64 * 1024 * 1024);
		const buffer = Buffer.alloc(length);
		await handle.read(buffer, 0, length, 0);
		return buffer;
	} finally {
		await handle.close();
	}
}

export async function extractMetadata(source: string | Buffer): Promise<PhotoMetadata> {
	let exif: Record<string, unknown> | undefined;
	try {
		exif = await (
			await import('exifr')
		).default.parse(await metadataBytes(source), {
			tiff: true,
			exif: true,
			gps: false,
			iptc: true,
			// The raw packet, parsed by xmpKeywords. Parsed XMP would also be merged over the EXIF values.
			xmp: { parse: false },
			icc: false,
			jfif: false,
			ihdr: false,
			reviveValues: false,
			translateValues: false
		});
	} catch {
		exif = undefined;
	}
	if (!exif) return { takenAt: null, caption: null, keywords: [] };
	const xmp = xmpKeywords(exif.xmp);
	const iptcCaption = iptcKeywords(exif.Caption)[0];

	return {
		takenAt:
			exifDate(exif.DateTimeOriginal) ?? exifDate(exif.CreateDate) ?? exifDate(exif.ModifyDate),
		caption: cleanCaption(xmpCaption(exif.xmp), iptcCaption, exif.ImageDescription),
		keywords: cleanKeywords(xmp.length ? xmp : iptcKeywords(exif.Keywords))
	};
}

export async function removePhotoFiles(key: string, ext: string) {
	await storage().delete(photoKeys(key, ext));
}

/** Where files being worked on are kept for a moment: DATA_DIR/tmp, or the system's on serverless. */
export function tempDir() {
	const dir = serverless ? path.join(os.tmpdir(), 'gallery') : paths.tmp;
	fs.mkdirSync(dir, { recursive: true });
	return dir;
}

export function tempFile(ext = 'upload') {
	return path.join(tempDir(), `${crypto.randomBytes(8).toString('hex')}.${ext}`);
}

/**
 * Runs `work` with a path on this machine for a stored file, for tools that need one (ffmpeg,
 * exifr): the file itself on local storage, otherwise a temporary download that's removed after.
 */
export async function withLocalFile<T>(
	key: string,
	work: (file: string) => Promise<T>
): Promise<T> {
	const store = storage();
	if (store.local) return work(path.join(paths.root, key));
	const source = await store.stream(key);
	if (!source) throw new Error(`${key} is missing from storage`);
	const file = tempFile(path.extname(key).slice(1) || 'bin');
	try {
		await pipeline(source, fs.createWriteStream(file));
		return await work(file);
	} finally {
		await fsp.rm(file, { force: true });
	}
}

/* ---------------------------------------------------------------- hero image */

export async function saveHeroImage(source: string) {
	const base = (await loadSharp())(source, { failOn: 'none' }).autoOrient();
	const [large, small] = await Promise.all([
		base
			.clone()
			.resize(2400, 2400, { fit: 'inside', withoutEnlargement: true })
			.webp({ quality: 84 })
			.toBuffer(),
		base
			.clone()
			.resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
			.webp({ quality: 82 })
			.toBuffer()
	]);
	const store = storage();
	await Promise.all([
		store.put(keys.hero('large'), large, { contentType: 'image/webp' }),
		store.put(keys.hero('small'), small, { contentType: 'image/webp' })
	]);
}

export async function removeHeroImage() {
	await storage().delete([keys.hero('large'), keys.hero('small')]);
}
