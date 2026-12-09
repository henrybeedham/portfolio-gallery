/**
 * How a theme's colours are made. Shared by the server (themes.ts) and the theme editor, so the
 * editor's preview is exactly what the site will show.
 *
 * Each theme has a light and a dark variant. A variant is three seed colours (background, text and
 * accent), from which every other colour is derived, plus any colours set by hand. A theme with
 * only one variant gets the other generated from it.
 */
import {
	adjust,
	chroma,
	contrast,
	distance,
	ensureContrast,
	formatColor,
	hue,
	lightness,
	mix,
	normaliseColor,
	parseColor,
	withAlpha,
	type Rgba
} from './color.js';

export type Variant = 'light' | 'dark';
/** What the site, an album or the admin shows: one variant, or whichever the device prefers. */
export type Scheme = 'system' | Variant;
export const SCHEMES: Scheme[] = ['system', 'light', 'dark'];
export const VARIANTS: Variant[] = ['light', 'dark'];

export interface Seeds {
	bg: string;
	text: string;
	accent: string;
}

/** A variant as stored: seeds plus the colours set by hand. */
export interface VariantSource {
	seeds: Seeds;
	colors: Record<string, string>;
}

export interface TokenInfo {
	key: string;
	label: string;
	/** Optional colours have fallbacks in the CSS, so they can be left unset. */
	optional?: boolean;
}

export const TOKEN_GROUPS: { label: string; tokens: TokenInfo[] }[] = [
	{
		label: 'Backgrounds',
		tokens: [
			{ key: 'bg', label: 'Page' },
			{ key: 'bg-elevated', label: 'Cards and panels' },
			{ key: 'surface', label: 'Hover fill' },
			{ key: 'surface-strong', label: 'Strong fill' },
			{ key: 'placeholder', label: 'Image placeholder' }
		]
	},
	{
		label: 'Text',
		tokens: [
			{ key: 'text', label: 'Text' },
			{ key: 'text-muted', label: 'Muted text' },
			{ key: 'text-subtle', label: 'Subtle text' }
		]
	},
	{
		label: 'Lines',
		tokens: [
			{ key: 'border', label: 'Hairline' },
			{ key: 'border-strong', label: 'Strong line' }
		]
	},
	{
		label: 'Accent',
		tokens: [
			{ key: 'highlight', label: 'Highlight', optional: true },
			{ key: 'accent', label: 'Selected fill' },
			{ key: 'accent-text', label: 'Text on selected' }
		]
	},
	{
		label: 'Overlays',
		tokens: [
			{ key: 'header-bg', label: 'Header' },
			{ key: 'overlay', label: 'Scrim' },
			{ key: 'lightbox-bg', label: 'Photo viewer' }
		]
	},
	{
		label: 'Status',
		tokens: [
			{ key: 'danger', label: 'Danger' },
			{ key: 'danger-soft', label: 'Danger tint' },
			{ key: 'warning', label: 'Warning' },
			{ key: 'warning-soft', label: 'Warning tint' },
			{ key: 'success', label: 'Success' },
			{ key: 'success-soft', label: 'Success tint' }
		]
	},
	{
		label: 'Charts',
		tokens: [1, 2, 3, 4].map((n) => ({ key: `chart-${n}`, label: `Series ${n}`, optional: true }))
	},
	{
		label: 'Job stages',
		tokens: ['overdue', 'deliver', 'invoice', 'awaiting', 'upcoming', 'done'].map((stage) => ({
			key: `stage-${stage}`,
			label: stage.charAt(0).toUpperCase() + stage.slice(1),
			optional: true
		}))
	}
];

export const TOKEN_KEYS = TOKEN_GROUPS.flatMap((group) => group.tokens.map((token) => token.key));

const WHITE: Rgba = { r: 255, g: 255, b: 255, a: 1 };
const BLACK: Rgba = { r: 0, g: 0, b: 0, a: 1 };

export const DEFAULT_SEEDS: Record<Variant, Seeds> = {
	light: { bg: '#f6f1e8', text: '#26231f', accent: '#26231f' },
	dark: { bg: '#141311', text: '#ece5d9', accent: '#ece5d9' }
};

function read(value: string | undefined, fallback: string): Rgba {
	return parseColor(value) ?? (parseColor(fallback) as Rgba);
}

/** A status colour of a fixed hue, readable on the background. */
function status(hue: number, variant: Variant, bg: Rgba, chromaLight: number, chromaDark: number) {
	const base =
		variant === 'dark'
			? adjust(bg, () => ({ l: 0.78, c: chromaDark, h: hue }))
			: adjust(bg, () => ({ l: 0.5, c: chromaLight, h: hue }));
	return ensureContrast({ ...base, a: 1 }, bg, 4.5);
}

/** Every colour of a variant, from its three seeds. */
export function deriveColors(seeds: Seeds, variant: Variant): Record<string, string> {
	const dark = variant === 'dark';
	const bg = { ...read(seeds.bg, DEFAULT_SEEDS[variant].bg), a: 1 };
	const text = { ...read(seeds.text, DEFAULT_SEEDS[variant].text), a: 1 };
	const accent = { ...read(seeds.accent, seeds.text), a: 1 };
	// Backgrounds and lines step from the page towards the ink in lightness, keeping the page's hue
	// and gaining a little colour, as hand-made themes do.
	const bgL = lightness(bg);
	const textL = lightness(text);
	const bgC = chroma(bg);
	const toward = (amount: number) =>
		adjust(mix(bg, text, amount), () => ({
			l: bgL + (textL - bgL) * amount,
			c: bgC * (1 + amount * 2.2),
			h: hue(bg)
		}));
	// Secondary text takes the page's hue when the ink itself is close to grey.
	const textTone = (amount: number) => {
		const base = mix(text, bg, amount);
		return chroma(text) >= 0.02
			? base
			: adjust(base, () => ({ c: Math.max(chroma(base), bgC * 0.9), h: hue(bg) }));
	};

	const elevated = dark ? toward(0.035) : mix(bg, WHITE, 0.45);
	const danger = status(30, variant, bg, 0.13, 0.11);
	const warning = status(80, variant, bg, 0.11, 0.11);
	const success = status(150, variant, bg, 0.1, 0.09);
	// Text on the accent: the page or ink colour when it reads well, otherwise white or black.
	const onAccent =
		[bg, text].find((c) => contrast(c, accent) >= 4.5) ??
		(contrast(WHITE, accent) >= contrast(BLACK, accent) ? WHITE : BLACK);

	const colors: Record<string, string> = {
		bg: formatColor(bg),
		'bg-elevated': formatColor(elevated),
		surface: formatColor(toward(dark ? 0.06 : 0.04)),
		'surface-strong': formatColor(toward(dark ? 0.1 : 0.085)),
		placeholder: formatColor(toward(dark ? 0.08 : 0.06)),
		text: formatColor(text),
		'text-muted': formatColor(textTone(0.33)),
		'text-subtle': formatColor(textTone(0.52)),
		border: formatColor(toward(dark ? 0.14 : 0.12)),
		'border-strong': formatColor(toward(0.25)),
		accent: formatColor(accent),
		'accent-text': formatColor(onAccent),
		'header-bg': formatColor(withAlpha(bg, dark ? 0.76 : 0.78)),
		overlay: formatColor(withAlpha(bg, dark ? 0.84 : 0.82)),
		'lightbox-bg': formatColor(
			dark ? withAlpha(mix(bg, BLACK, 0.35), 0.95) : withAlpha(elevated, 0.96)
		),
		danger: formatColor(danger),
		'danger-soft': formatColor(withAlpha(danger, 0.1)),
		warning: formatColor(warning),
		'warning-soft': formatColor(withAlpha(warning, 0.1)),
		success: formatColor(success),
		'success-soft': formatColor(withAlpha(success, 0.1))
	};
	// A theme whose accent is its ink stays monochrome: no highlight, so eyebrows stay muted.
	if (distance(accent, text) > 0.02) colors.highlight = formatColor(accent);
	return colors;
}

/** The seeds a finished set of colours was made from, as near as can be told. */
export function inferSeeds(colors: Record<string, string>, variant: Variant): Seeds {
	const fallback = DEFAULT_SEEDS[variant];
	const pick = (value: string | undefined, other: string) =>
		value && parseColor(value) ? normaliseColor(value) : other;
	const text = pick(colors.text, fallback.text);
	return {
		bg: pick(colors.bg, fallback.bg),
		text,
		accent: pick(colors.highlight ?? colors.accent, text)
	};
}

/** The colours that differ from what the seeds give, i.e. the ones set by hand. */
export function handSet(seeds: Seeds, colors: Record<string, string>, variant: Variant) {
	const derived = deriveColors(seeds, variant);
	return Object.fromEntries(
		Object.entries(colors).filter(([key, value]) => normaliseColor(value) !== (derived[key] ?? ''))
	);
}

/** A variant's finished colours: derived from its seeds, then the colours set by hand. */
export function resolveVariant(source: VariantSource, variant: Variant): Record<string, string> {
	return { ...deriveColors(source.seeds, variant), ...source.colors };
}

/** Seeds for the other variant of a theme, keeping its hues. */
export function oppositeSeeds(seeds: Seeds, from: Variant): Seeds {
	const to: Variant = from === 'light' ? 'dark' : 'light';
	const bg = read(seeds.bg, DEFAULT_SEEDS[from].bg);
	const text = read(seeds.text, DEFAULT_SEEDS[from].text);
	const accent = read(seeds.accent, seeds.text);
	const monochrome = distance(accent, text) <= 0.02;

	const newBg =
		to === 'dark'
			? adjust(bg, ({ c }) => ({ l: 0.2, c: Math.min(Math.max(c, 0.008) * 1.3, 0.05) }))
			: adjust(bg, ({ c }) => ({ l: 0.955, c: Math.min(c * 0.7, 0.03) }));
	// The new ink takes the page's hue: cream type on a dark theme becomes bottle-green ink on its
	// light side, navy type becomes pale blue-white.
	const bgC = chroma(bg);
	const newText =
		to === 'dark'
			? adjust(bg, () => ({ l: 0.93, c: Math.min(bgC * 0.8, 0.02), h: hue(bg) }))
			: adjust(bg, () => ({ l: 0.27, c: Math.min(Math.max(bgC, 0.01) * 1.4, 0.06), h: hue(bg) }));
	let newAccent = newText;
	if (!monochrome) {
		const l = lightness(accent);
		newAccent =
			to === 'dark'
				? adjust(accent, () => ({ l: Math.max(l, 0.76) }))
				: adjust(accent, () => ({ l: Math.min(l, 0.5) }));
		// Keep an accent that was barely coloured from turning grey, and make it readable.
		if (chroma(newAccent) < 0.02 && chroma(accent) >= 0.02) {
			newAccent = adjust(newAccent, () => ({ c: chroma(accent) }));
		}
		newAccent = ensureContrast(newAccent, newBg, 4.5);
	}
	return {
		bg: formatColor({ ...newBg, a: 1 }),
		text: formatColor({ ...newText, a: 1 }),
		accent: formatColor({ ...newAccent, a: 1 })
	};
}

/** Colours that the contrast setting moves towards the text (above 100) or the background. */
const CONTRAST_TOKENS = ['text-muted', 'text-subtle', 'border', 'border-strong'];

/** Applies the contrast setting (50–150, 100 = as designed) to a variant's finished colours. */
export function applyContrast(colors: Record<string, string>, percent: number) {
	if (percent === 100) return colors;
	const bg = parseColor(colors.bg);
	const text = parseColor(colors.text);
	if (!bg || !text) return colors;
	const out = { ...colors };
	const f = percent / 100;
	for (const key of CONTRAST_TOKENS) {
		const color = parseColor(colors[key]);
		if (!color || color.a < 1) continue;
		out[key] = formatColor(f < 1 ? mix(bg, color, f) : mix(color, text, Math.min(f - 1, 0.9)));
	}
	return out;
}
