/**
 * The site's icons (browser tab, Home Screen, notifications): a custom HB monogram, or the site
 * title's initials in the heading font. The colours follow the site or album theme. PNGs are
 * rendered from the same SVG with sharp and kept in memory.
 */
import type * as Fontkit from 'fontkit';
import { getSettings } from './settings.js';
import { DEFAULT_HEADING_FONT, defaultFontForPdf, fontForPdf, fontsStamp } from './fonts.js';
import { loadSharp } from './images.js';
import { appearanceVersion, type Theme } from './themes.js';
import type { Scheme, Variant } from '#lib/types.js';
import { siteInitials } from '#lib/utils.js';

/** The heading font as fontkit can read it (not WOFF2), or the default when an upload is only WOFF2. */
const fonts = new Map<string, Fontkit.Font>();

async function headingFont(): Promise<{ id: string; font: Fontkit.Font }> {
	// Uploaded fonts can be replaced under the same id, so the stamp is part of the key.
	const id = `${getSettings().headingFont}:${fontsStamp()}`;
	let font = fonts.get(id);
	if (!font) {
		if (fonts.size > 20) fonts.clear();
		const data =
			(await fontForPdf(getSettings().headingFont, 400, DEFAULT_HEADING_FONT)) ??
			(await defaultFontForPdf('heading', 400));
		const fontkit = await import('fontkit');
		font = fontkit.create(data) as Fontkit.Font;
		fonts.set(id, font);
	}
	return { id, font };
}

/** Capital letters stand this tall on the 64-unit square, and the monogram at most this wide. */
const CAP_HEIGHT = 21.94;
const MAX_WIDTH = 40;
/** Space added between letters, in font units (a thousandth of the type size): set a little tight. */
const TRACKING = -30;

const monograms = new Map<string, string>();

const HB_MONOGRAM =
	'M7 15h15v3h-4v12h11V18h-4v-3h20c8 0 12 3 12 8 0 4-2 7-7 8 6 1 9 4 9 8 0 6-5 10-13 10H25v-3h4V34H18v12h4v3H7v-3h4V18H7Zm29 3v11h7c4 0 7-2 7-6 0-3-2-5-7-5Zm0 15v13h8c5 0 8-2 8-7 0-4-3-6-8-6Z';

/** The initials as one SVG path on the 64-unit square, centred on their capital height. */
async function monogramPath(initials: string): Promise<string> {
	const { id, font } = await headingFont();
	const key = `${id}:${initials}`;
	let d = monograms.get(key);
	if (d === undefined) {
		const run = font.layout(initials);
		const width = run.bbox.maxX - run.bbox.minX + TRACKING * (run.glyphs.length - 1);
		const scale = Math.min(CAP_HEIGHT / font.capHeight, width > 0 ? MAX_WIDTH / width : Infinity);
		const left = 32 - (width * scale) / 2 - run.bbox.minX * scale;
		const baseline = 32 + (font.capHeight * scale) / 2;
		let x = 0;
		d = run.glyphs
			.map((glyph, i) => {
				const position = run.positions[i];
				const path = glyph.path
					.transform(
						scale,
						0,
						0,
						-scale,
						left + (x + position.xOffset) * scale,
						baseline - position.yOffset * scale
					)
					.toSVG();
				x += position.xAdvance + TRACKING;
				return path;
			})
			.join('')
			.replace(/-?\d+\.\d+/g, (n) => String(Math.round(Number(n) * 100) / 100));
		monograms.set(key, d);
	}
	return d;
}

/** The initials the icons show now. */
export function iconInitials() {
	return siteInitials(getSettings().siteTitle);
}

/**
 * The favicon has rounded corners of its own. The PNGs fill the square, because iOS and Android
 * round or mask Home Screen icons themselves.
 */
function iconColors(colors: Record<string, string>, branded: boolean) {
	// Theme colours are checked against a strict pattern when themes load (no quotes or brackets).
	return {
		bg: colors['bg-elevated'] ?? colors.bg ?? '#ffffff',
		ink: (branded ? colors.accent : colors.text) ?? colors.text ?? '#000000'
	};
}

/** The icon as SVG. A `system` icon carries both variants and follows the device's appearance. */
export async function iconSvg(theme: Theme, scheme: Scheme, rounded: boolean): Promise<string> {
	const initials = iconInitials();
	const branded = initials === 'HB';
	const light = iconColors(theme.colors[scheme === 'dark' ? 'dark' : 'light'], branded);
	const dark = iconColors(theme.colors.dark, branded);
	const rules = (c: ReturnType<typeof iconColors>) => `.b{fill:${c.bg}}.t{fill:${c.ink}}`;
	const style =
		scheme === 'system'
			? `${rules(light)}@media (prefers-color-scheme: dark){${rules(dark)}}`
			: rules(light);
	const path = branded ? HB_MONOGRAM : await monogramPath(initials);
	return (
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">` +
		`<style>${style}</style>` +
		`<rect class="b" width="64" height="64" rx="${rounded ? 12 : 0}"/>` +
		`<path class="t" fill-rule="${branded ? 'evenodd' : 'nonzero'}" d="${path}"/>` +
		`</svg>`
	);
}

const pngs = new Map<string, Promise<Buffer>>();

export async function iconPng(theme: Theme, variant: Variant, size: number): Promise<Buffer> {
	const key = `${theme.id}:${variant}:${appearanceVersion()}:${iconInitials()}:${size}`;
	let png = pngs.get(key);
	if (!png) {
		// Old versions of a theme are never asked for again once pages reload, so start afresh.
		if (pngs.size > 60) pngs.clear();
		const sharp = await loadSharp();
		png = sharp(Buffer.from(await iconSvg(theme, variant, false)), { density: (72 * size) / 64 })
			.resize(size, size)
			.flatten({ background: theme.colors[variant].bg ?? '#ffffff' })
			.png()
			.toBuffer();
		png.catch(() => pngs.delete(key));
		pngs.set(key, png);
	}
	return png;
}
