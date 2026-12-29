/**
 * Typefaces for headings and body text (Settings → Appearance).
 *
 * Bundled fonts are static @fontsource packages, served from node_modules by
 * /site/fonts/[id]/[file]: browsers get the latin and latin-ext WOFF2 subsets, and PDFKit and
 * fontkit (invoices, the site icon) get the latin WOFF, since they can't read WOFF2. Uploaded fonts
 * are kept in the database (`fonts`, `font_files`), so backups include them.
 */
import crypto from 'node:crypto';
import { get, insert, run, transaction } from './db.js';
import { configChanged, snapshot, type FontFileRow, type FontRow } from './snapshot.js';
import type { FontCategory, FontSummary } from '#lib/types.js';

interface BundledFont {
	id: string;
	name: string;
	category: FontCategory;
}

/** Keep each one's package in package.json. */
const BUNDLED: BundledFont[] = [
	{ id: 'playfair-display', name: 'Playfair Display', category: 'serif' },
	{ id: 'cormorant-garamond', name: 'Cormorant Garamond', category: 'serif' },
	{ id: 'eb-garamond', name: 'EB Garamond', category: 'serif' },
	{ id: 'lora', name: 'Lora', category: 'serif' },
	{ id: 'libre-baskerville', name: 'Libre Baskerville', category: 'serif' },
	{ id: 'fraunces', name: 'Fraunces', category: 'serif' },
	{ id: 'dm-serif-display', name: 'DM Serif Display', category: 'serif' },
	{ id: 'spectral', name: 'Spectral', category: 'serif' },
	{ id: 'inter', name: 'Inter', category: 'sans' },
	{ id: 'dm-sans', name: 'DM Sans', category: 'sans' },
	{ id: 'work-sans', name: 'Work Sans', category: 'sans' },
	{ id: 'manrope', name: 'Manrope', category: 'sans' },
	{ id: 'karla', name: 'Karla', category: 'sans' },
	{ id: 'jost', name: 'Jost', category: 'sans' },
	{ id: 'figtree', name: 'Figtree', category: 'sans' },
	{ id: 'instrument-sans', name: 'Instrument Sans', category: 'sans' }
];

export const DEFAULT_HEADING_FONT = 'lora';
export const DEFAULT_BODY_FONT = 'inter';

const FALLBACKS: Record<FontCategory, string> = {
	serif: `Georgia, 'Times New Roman', serif`,
	sans: `ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif`
};

/** The unicode ranges of Fontsource's (Google Fonts') latin and latin-ext subsets. */
const SUBSETS = {
	latin:
		'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
	'latin-ext':
		'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF'
} as const;
type Subset = keyof typeof SUBSETS;

/** The weights and styles a heading or body font is loaded in (see app.css). */
const FACES = {
	heading: [
		{ weight: 400, style: 'normal' },
		{ weight: 400, style: 'italic' }
	],
	body: [
		{ weight: 400, style: 'normal' },
		{ weight: 500, style: 'normal' },
		{ weight: 600, style: 'normal' },
		{ weight: 700, style: 'normal' },
		{ weight: 400, style: 'italic' }
	]
} as const;

type Style = 'normal' | 'italic';

/* --------------------------------------------------------------- bundled */

/*
 * The bundled fonts' files, through Vite rather than read from node_modules at run time, so they
 * come with the app wherever it runs (serverless hosting has no node_modules folder to read).
 * Browsers get the WOFF2 subsets as static assets (hashed, cached for good); PDFKit and fontkit get
 * the latin WOFF, inlined and loaded only when wanted.
 */
const WOFF2 = import.meta.glob<string>(
	[
		'/node_modules/@fontsource/*/files/*-{latin,latin-ext}-{400,500,600,700}-normal.woff2',
		'/node_modules/@fontsource/*/files/*-{latin,latin-ext}-400-italic.woff2'
	],
	{ query: '?url', import: 'default', eager: true, exhaustive: true }
);
const WOFF = import.meta.glob<string>(
	'/node_modules/@fontsource/*/files/*-latin-{400,500,600,700}-normal.woff',
	{ query: '?inline', import: 'default', exhaustive: true }
);

function bundledPath(id: string, subset: Subset, weight: number, style: Style, ext: string) {
	return `/node_modules/@fontsource/${id}/files/${id}-${subset}-${weight}-${style}.${ext}`;
}

/** Whether the font's package is installed. */
function isBundled(id: string) {
	return bundledPath(id, 'latin', 400, 'normal', 'woff2') in WOFF2;
}

/** A WOFF2 file's URL for the browser, or null when there's no such file. */
function bundledUrl(id: string, subset: Subset, weight: number, style: Style): string | null {
	return WOFF2[bundledPath(id, subset, weight, style, 'woff2')] ?? null;
}

/** A latin WOFF, for PDFKit and fontkit. */
async function bundledWoff(id: string, weight: number): Promise<Buffer | null> {
	const load = WOFF[bundledPath(id, 'latin', weight, 'normal', 'woff')];
	if (!load) return null;
	const dataUrl = await load();
	return Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
}

/* -------------------------------------------------------------- uploaded */

type FontFormat = FontFileRow['format'];

function uploadedFonts(): FontRow[] {
	return snapshot().fonts;
}

function uploadedFiles(fontId: string): FontFileRow[] {
	return snapshot().fontFiles.filter((file) => file.font_id === fontId);
}

/* ---------------------------------------------------------------- lookup */

/**
 * The device's own interface font: San Francisco on Apple devices, Segoe UI on Windows, Roboto on
 * Android. Nothing to download; invoices and icons use the defaults instead.
 */
const SYSTEM_FONT: FontSummary = {
	id: 'system',
	name: 'System',
	category: 'sans',
	source: 'built-in',
	files: []
};
const SYSTEM_STACK = `-apple-system, BlinkMacSystemFont, system-ui, 'Segoe UI', Roboto, sans-serif`;

export function listFonts(): FontSummary[] {
	const bundled = BUNDLED.filter((font) => isBundled(font.id)).map((font): FontSummary => ({
		...font,
		source: 'built-in',
		files: []
	}));
	bundled.unshift(SYSTEM_FONT);
	const uploaded = uploadedFonts().map((font): FontSummary => ({
		id: font.id,
		name: font.family,
		category: font.category === 'serif' ? 'serif' : 'sans',
		source: 'uploaded',
		files: uploadedFiles(font.id).map((file) => ({
			id: file.id,
			weight:
				file.weight_min === file.weight_max
					? String(file.weight_min)
					: `${file.weight_min}–${file.weight_max}`,
			style: file.style,
			format: file.format
		}))
	}));
	return [...bundled, ...uploaded];
}

export function hasFont(id: string): boolean {
	return listFonts().some((font) => font.id === id);
}

function findFont(id: string, fallback: string): FontSummary {
	const fonts = listFonts();
	return (
		fonts.find((font) => font.id === id) ?? fonts.find((font) => font.id === fallback) ?? fonts[0]
	);
}

/** Font family names go inside quotes in CSS, so only plain characters are kept. */
function cssFamily(name: string) {
	return name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'Font';
}

/* ------------------------------------------------------------------- CSS */

/**
 * The files worth fetching before the stylesheet asks for them: the Latin regular of the heading
 * and body fonts, which nearly every page shows straight away. Bundled fonts only; uploads can
 * be variable or split in ways that make the right file a guess.
 */
export function fontPreloads(headingId: string, bodyId: string): string[] {
	const fonts = [findFont(headingId, DEFAULT_HEADING_FONT), findFont(bodyId, DEFAULT_BODY_FONT)];
	const urls = new Set<string>();
	for (const font of fonts) {
		if (font.source !== 'built-in' || font.id === SYSTEM_FONT.id) continue;
		const url = bundledUrl(font.id, 'latin', 400, 'normal');
		if (url) urls.add(url);
	}
	return [...urls];
}

/**
 * `@font-face` rules for the heading and body fonts, and the custom properties that use them.
 * `version` busts the cache of uploaded files, which can be replaced under the same id.
 */
export function fontCss(headingId: string, bodyId: string, version: string): string {
	const heading = findFont(headingId, DEFAULT_HEADING_FONT);
	const body = findFont(bodyId, DEFAULT_BODY_FONT);
	const rules: string[] = [];
	const faces = new Map<string, Set<string>>();
	const want = (font: FontSummary, role: keyof typeof FACES) => {
		const set = faces.get(font.id) ?? new Set<string>();
		for (const face of FACES[role]) set.add(`${face.weight}-${face.style}`);
		faces.set(font.id, set);
	};
	want(heading, 'heading');
	want(body, 'body');

	for (const [id, set] of faces) {
		const font = id === heading.id ? heading : body;
		const family = cssFamily(font.name);
		if (font.id === SYSTEM_FONT.id) continue;
		if (font.source === 'built-in') {
			for (const face of set) {
				const [weight, style] = face.split('-') as [string, Style];
				for (const subset of Object.keys(SUBSETS) as Subset[]) {
					const url = bundledUrl(font.id, subset, Number(weight), style);
					if (!url) continue;
					rules.push(
						`@font-face{font-family:'${family}';font-style:${style};font-weight:${weight};font-display:swap;` +
							`src:url(${url}) format('woff2');` +
							`unicode-range:${SUBSETS[subset]}}`
					);
				}
			}
		} else {
			for (const file of uploadedFiles(font.id)) {
				const ext = FORMAT_EXT[file.format];
				rules.push(
					`@font-face{font-family:'${family}';font-style:${file.style};` +
						`font-weight:${file.weight_min === file.weight_max ? file.weight_min : `${file.weight_min} ${file.weight_max}`};` +
						`font-display:swap;src:url(/site/fonts/${font.id}/${file.id}.${ext}?v=${version}) format('${file.format}')}`
				);
			}
		}
	}
	const stack = (font: FontSummary) =>
		font.id === SYSTEM_FONT.id
			? SYSTEM_STACK
			: `'${cssFamily(font.name)}',${FALLBACKS[font.category]}`;
	rules.push(`:root{--font-serif:${stack(heading)};--font-sans:${stack(body)}}`);
	return rules.join('\n');
}

/* ----------------------------------------------------------------- files */

const FORMAT_EXT: Record<FontFormat, string> = {
	woff2: 'woff2',
	woff: 'woff',
	truetype: 'ttf',
	opentype: 'otf'
};

const MIME: Record<FontFormat, string> = {
	woff2: 'font/woff2',
	woff: 'font/woff',
	truetype: 'font/ttf',
	opentype: 'font/otf'
};

/** A font file for /site/fonts: `latin-400-normal.woff2` (bundled) or `<file id>.<ext>` (uploaded). */
export async function fontFile(
	id: string,
	file: string
): Promise<{ body: Buffer; type: string } | { redirect: string } | null> {
	const bundled = BUNDLED.find((font) => font.id === id);
	if (bundled) {
		const match = /^(latin|latin-ext)-(\d{3})-(normal|italic)\.woff2$/.exec(file);
		if (!match) return null;
		// Pages link the asset itself now; this answers stylesheets cached from before.
		const url = bundledUrl(id, match[1] as Subset, Number(match[2]), match[3] as Style);
		return url ? { redirect: url } : null;
	}
	const match = /^(\d+)\.(woff2|woff|ttf|otf)$/.exec(file);
	if (!match) return null;
	const row = await get<{ format: FontFormat; data: Uint8Array }>(
		'SELECT format, data FROM font_files WHERE id = ? AND font_id = ?',
		Number(match[1]),
		id
	);
	return row ? { body: Buffer.from(row.data), type: MIME[row.format] } : null;
}

/**
 * A font as PDFKit and fontkit can read it (not WOFF2), in the nearest weight to the one asked for,
 * or null when there's none (an upload that's only WOFF2).
 */
export async function fontForPdf(
	id: string,
	weight: number,
	fallback: string
): Promise<Buffer | null> {
	const font = findFont(id, fallback);
	if (font.id === SYSTEM_FONT.id) return null;
	if (font.source === 'built-in') {
		for (const w of [weight, 400, 500, 600, 700]) {
			const file = await bundledWoff(font.id, w);
			if (file) return file;
		}
		return null;
	}
	const row = await get<{ data: Uint8Array }>(
		`SELECT data FROM font_files WHERE font_id = ? AND format != 'woff2' AND style = 'normal'
		 ORDER BY CASE WHEN ?::int BETWEEN weight_min AND weight_max THEN 0 ELSE 1 END,
		          LEAST(ABS(weight_min - ?::int), ABS(weight_max - ?::int))
		 LIMIT 1`,
		font.id,
		weight,
		weight,
		weight
	);
	return row ? Buffer.from(row.data) : null;
}

/**
 * A font for the iPhone app, in the nearest weight, or null for the device's own. iOS reads WOFF2
 * too, so an upload that's only WOFF2 works there.
 */
export async function fontForApp(id: string, weight: number): Promise<Buffer | null> {
	const font = await fontForPdf(id, weight, id);
	if (font || !uploadedFonts().some((row) => row.id === id)) return font;
	const row = await get<{ data: Uint8Array }>(
		`SELECT data FROM font_files WHERE font_id = ? AND style = 'normal'
		 ORDER BY LEAST(ABS(weight_min - ?::int), ABS(weight_max - ?::int)) LIMIT 1`,
		id,
		weight,
		weight
	);
	return row ? Buffer.from(row.data) : null;
}

/** The bundled default for a role, as PDFKit can read it. */
export async function defaultFontForPdf(role: 'heading' | 'body', weight: number): Promise<Buffer> {
	const id = role === 'heading' ? DEFAULT_HEADING_FONT : DEFAULT_BODY_FONT;
	return (await fontForPdf(id, weight, id)) as Buffer;
}

/* ---------------------------------------------------------------- upload */

const SIGNATURES: [string, FontFormat][] = [
	['wOF2', 'woff2'],
	['wOFF', 'woff'],
	['OTTO', 'opentype'],
	['\x00\x01\x00\x00', 'truetype'],
	['true', 'truetype']
];

/** The parts of a fontkit font read here (its types don't list them all). */
interface FontInfo {
	familyName?: string;
	subfamilyName?: string;
	italicAngle?: number;
	getName?(key: string): string | null;
	variationAxes?: Record<string, { min: number; max: number }>;
	'OS/2'?: { usWeightClass?: number; fsSelection?: { italic?: boolean }; panose?: number[] };
}

export interface FontUploadResult {
	font: string;
	file: string;
	family: string;
	weight: string;
	style: Style;
}

/** Reads a font file and adds it to the family it names, creating the family if it's new. */
export async function addFontFile(name: string, data: Buffer): Promise<FontUploadResult> {
	const signature = data.subarray(0, 4).toString('latin1');
	const format = SIGNATURES.find(([sig]) => sig === signature)?.[1];
	if (!format) throw new Error('That isn’t a font file. Use .woff2, .woff, .ttf or .otf.');

	let parsed: FontInfo;
	try {
		const created = (await import('fontkit')).create(data);
		if ('fonts' in created) throw new Error('collection');
		parsed = created as unknown as FontInfo;
	} catch {
		throw new Error('The font couldn’t be read. Font collections (.ttc) aren’t supported.');
	}

	const family = cssFamily(
		parsed.getName?.('preferredFamily') ?? parsed.familyName ?? name.replace(/\.[a-z0-9]+$/i, '')
	);
	const os2 = parsed['OS/2'];
	const weightAxis = parsed.variationAxes?.wght;
	const weightMin = weightAxis ? Math.round(weightAxis.min) : (os2?.usWeightClass ?? 400);
	const weightMax = weightAxis ? Math.round(weightAxis.max) : weightMin;
	const italic =
		Boolean(os2?.fsSelection?.italic) ||
		Boolean(parsed.italicAngle) ||
		/italic|oblique/i.test(parsed.subfamilyName ?? '');
	const style: Style = italic ? 'italic' : 'normal';
	// Panose says whether it has serifs; sans unless it's clearly a serif face.
	const panose = os2?.panose;
	const category: FontCategory =
		panose && panose[0] === 2 && panose[1] >= 2 && panose[1] <= 10 ? 'serif' : 'sans';

	const id =
		'u-' +
		(family
			.normalize('NFKD')
			.replace(/[̀-ͯ]/g, '')
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '')
			.slice(0, 36) || crypto.randomBytes(4).toString('hex'));

	const fileId = await transaction(async () => {
		await run(
			'INSERT INTO fonts (id, family, category) VALUES (?, ?, ?) ON CONFLICT (id) DO NOTHING',
			id,
			family,
			category
		);
		// The same weight, style and format again replaces the earlier file.
		await run(
			'DELETE FROM font_files WHERE font_id = ? AND weight_min = ? AND weight_max = ? AND style = ? AND format = ?',
			id,
			weightMin,
			weightMax,
			style,
			format
		);
		return insert(
			'INSERT INTO font_files (font_id, weight_min, weight_max, style, format, data) VALUES (?, ?, ?, ?, ?, ?)',
			id,
			weightMin,
			weightMax,
			style,
			format,
			data
		);
	});
	await configChanged();
	return {
		font: id,
		file: String(fileId),
		family,
		weight: weightMin === weightMax ? String(weightMin) : `${weightMin}–${weightMax}`,
		style
	};
}

export async function setFontCategory(id: string, category: FontCategory): Promise<boolean> {
	const { changes } = await run('UPDATE fonts SET category = ? WHERE id = ?', category, id);
	if (changes) await configChanged();
	return changes > 0;
}

export async function deleteFont(id: string): Promise<boolean> {
	const { changes } = await run('DELETE FROM fonts WHERE id = ?', id);
	if (changes) await configChanged();
	return changes > 0;
}

/** A short fingerprint of the uploaded fonts, so URLs and icons change when they do. */
export function fontsStamp(): string {
	return snapshot()
		.fontFiles.map((file) => `${file.id}:${file.size}`)
		.join(',');
}
