/**
 * Colour maths shared by the server (themes, invoices, icons) and the browser (the theme editor).
 * Mixing and lightness changes happen in OKLab, so blends stay even across hues.
 */

export interface Rgba {
	/** 0–255 */
	r: number;
	g: number;
	b: number;
	/** 0–1 */
	a: number;
}

interface Oklch {
	l: number;
	c: number;
	h: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
	const k = (n: number) => (n + h / 30) % 12;
	const a = s * Math.min(l, 1 - l);
	const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
	return [f(0) * 255, f(8) * 255, f(4) * 255];
}

/** Reads `#rgb`, `#rrggbb(aa)`, `rgb()`/`rgba()` and `hsl()`/`hsla()`. Anything else is null. */
export function parseColor(value: string | null | undefined): Rgba | null {
	if (!value) return null;
	const v = value.trim().toLowerCase();
	let match = /^#([0-9a-f]{3,8})$/.exec(v);
	if (match) {
		let hex = match[1];
		if (hex.length === 3 || hex.length === 4) hex = hex.replace(/./g, '$&$&');
		if (hex.length !== 6 && hex.length !== 8) return null;
		const n = (i: number) => parseInt(hex.slice(i, i + 2), 16);
		return { r: n(0), g: n(2), b: n(4), a: hex.length === 8 ? n(6) / 255 : 1 };
	}
	match = /^(rgba?|hsla?)\(([^)]+)\)$/.exec(v);
	if (!match) return null;
	const parts = match[2].split(/[\s,/]+/).filter(Boolean);
	if (parts.length < 3) return null;
	const num = (p: string, scale: number) =>
		p.endsWith('%') ? (parseFloat(p) / 100) * scale : parseFloat(p);
	const alpha = parts[3] ? num(parts[3], 1) : 1;
	let rgb: [number, number, number];
	if (match[1].startsWith('rgb')) {
		rgb = [num(parts[0], 255), num(parts[1], 255), num(parts[2], 255)];
	} else {
		// Saturation and lightness are percentages, with or without the % sign.
		rgb = hslToRgb(parseFloat(parts[0]), parseFloat(parts[1]) / 100, parseFloat(parts[2]) / 100);
	}
	if (rgb.some((c) => !Number.isFinite(c)) || !Number.isFinite(alpha)) return null;
	const [r, g, b] = rgb.map((c) => clamp(c, 0, 255));
	return { r, g, b, a: clamp(alpha, 0, 1) };
}

const hex2 = (n: number) =>
	Math.round(clamp(n, 0, 255))
		.toString(16)
		.padStart(2, '0');

/** `#rrggbb` when opaque, otherwise `rgba(r, g, b, a)`. */
export function formatColor(color: Rgba): string {
	if (color.a >= 0.999) return `#${hex2(color.r)}${hex2(color.g)}${hex2(color.b)}`;
	const c = (n: number) => Math.round(clamp(n, 0, 255));
	return `rgba(${c(color.r)}, ${c(color.g)}, ${c(color.b)}, ${Math.round(color.a * 1000) / 1000})`;
}

/** The colour as `#rrggbb`, ignoring alpha, for `<input type="color">`. */
export function toHex(value: string, fallback = '#000000'): string {
	const parsed = parseColor(value);
	return parsed ? formatColor({ ...parsed, a: 1 }) : fallback;
}

/** Normalises a colour string so equal colours compare equal; unreadable values are kept as typed. */
export function normaliseColor(value: string): string {
	const parsed = parseColor(value);
	return parsed ? formatColor(parsed) : value.trim();
}

/* ------------------------------------------------------------------ OKLab */

const toLinear = (c: number) => {
	const v = c / 255;
	return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const fromLinear = (v: number) =>
	255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.max(v, 0) ** (1 / 2.4) - 0.055);

function toOklab({ r, g, b }: Rgba): [number, number, number] {
	const [lr, lg, lb] = [toLinear(r), toLinear(g), toLinear(b)];
	const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
	const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
	const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
	return [
		0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
		1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
		0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
	];
}

function fromOklab([L, A, B]: [number, number, number], a = 1): Rgba {
	const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
	const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
	const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
	return {
		r: clamp(fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), 0, 255),
		g: clamp(fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), 0, 255),
		b: clamp(fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s), 0, 255),
		a
	};
}

function toOklch(color: Rgba): Oklch {
	const [l, a, b] = toOklab(color);
	return { l, c: Math.hypot(a, b), h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 };
}

function fromOklch({ l, c, h }: Oklch, alpha = 1): Rgba {
	const rad = (h * Math.PI) / 180;
	// Reduce chroma until the colour fits in sRGB, so hues don't shift when clamped.
	for (let chroma = c; chroma >= 0; chroma -= 0.005) {
		const lab: [number, number, number] = [l, chroma * Math.cos(rad), chroma * Math.sin(rad)];
		const rgb = fromOklabUnclamped(lab);
		if (rgb.every((v) => v >= -0.5 && v <= 255.5)) return fromOklab(lab, alpha);
	}
	return fromOklab([l, 0, 0], alpha);
}

function fromOklabUnclamped([L, A, B]: [number, number, number]): number[] {
	const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
	const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
	const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
	return [
		fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
		fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
		fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)
	];
}

/** `amount` of the way from `a` to `b`, in OKLab. Alpha is taken from `a`. */
export function mix(a: Rgba, b: Rgba, amount: number): Rgba {
	const x = toOklab(a);
	const y = toOklab(b);
	const t = clamp(amount, 0, 1);
	return fromOklab(
		[x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t],
		a.a
	);
}

export const withAlpha = (color: Rgba, a: number): Rgba => ({ ...color, a });

/** Perceptual distance (OKLab), roughly 0–1. Below about 0.02 colours look the same. */
export function distance(a: Rgba, b: Rgba): number {
	const x = toOklab(a);
	const y = toOklab(b);
	return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

/** WCAG relative luminance. */
export function luminance({ r, g, b }: Rgba): number {
	return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/** WCAG contrast ratio between two opaque colours, 1–21. */
export function contrast(a: Rgba, b: Rgba): number {
	const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
	return (x + 0.05) / (y + 0.05);
}

/** Blends a translucent colour over an opaque background. */
export function flatten(color: Rgba, over: Rgba): Rgba {
	const t = color.a;
	return {
		r: color.r * t + over.r * (1 - t),
		g: color.g * t + over.g * (1 - t),
		b: color.b * t + over.b * (1 - t),
		a: 1
	};
}

/** The colour with its OKLCH lightness and chroma changed, keeping its hue. */
export function adjust(color: Rgba, change: (lch: Oklch) => Partial<Oklch>): Rgba {
	const lch = toOklch(color);
	return fromOklch({ ...lch, ...change(lch) }, color.a);
}

export function lightness(color: Rgba): number {
	return toOklab(color)[0];
}

export function chroma(color: Rgba): number {
	return toOklch(color).c;
}

export function hue(color: Rgba): number {
	return toOklch(color).h;
}

/** Moves a colour's lightness away from `bg` until it reaches `ratio`, or as far as it can go. */
export function ensureContrast(color: Rgba, bg: Rgba, ratio: number): Rgba {
	if (contrast(color, bg) >= ratio) return color;
	const darker = lightness(bg) > 0.6;
	let current = color;
	for (let i = 0; i < 40 && contrast(current, bg) < ratio; i++) {
		current = adjust(current, ({ l }) => ({ l: clamp(l + (darker ? -0.02 : 0.02), 0, 1) }));
	}
	return current;
}
