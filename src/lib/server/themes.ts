/**
 * Colour themes, each with a light and a dark variant (theme-colors.ts says how colours are made).
 *
 * Built-in themes are src/lib/themes/*.json, bundled with the app. Themes made in the editor or
 * imported under Settings → Appearance are kept in the `themes` table, as the same JSON; one with a
 * built-in theme's id replaces it. Files in the old one-scheme format are still read.
 *
 * Pages get the CSS for their own theme and scheme only (`pageTheme`), with the fonts and interface
 * settings, so nothing else needs loading. See src/lib/themes/README.md for the format.
 */
import crypto from 'node:crypto';
import path from 'node:path';
import { all, get, run } from './db.js';
import { getSettings } from './settings.js';
import { fontCss, fontPreloads, fontsStamp } from './fonts.js';
import {
	VARIANTS,
	applyContrast,
	handSet,
	inferSeeds,
	oppositeSeeds,
	resolveVariant,
	type Scheme,
	type Seeds,
	type Variant,
	type VariantSource
} from '#lib/theme-colors.js';
import { parseColor } from '#lib/color.js';
import type { PageTheme, SiteSettings, ThemeDraft, ThemeSummary } from '#lib/types.js';
import { siteInitials } from '#lib/utils.js';

export const DEFAULT_THEME = 'paper';

/** Theme ids from before themes had two variants, and what they became (see db.ts, migration 25). */
const LEGACY: Record<string, { id: string; variant: Variant }> = {
	light: { id: 'paper', variant: 'light' },
	dark: { id: 'paper', variant: 'dark' },
	green: { id: 'green', variant: 'dark' }
};

export interface Theme {
	id: string;
	name: string;
	description: string;
	order: number;
	source: ThemeSummary['source'];
	/** The variants as designed; null where one is generated from the other. */
	sources: Record<Variant, VariantSource | null>;
	/** Every colour of each variant, keyed by CSS custom property name without the dashes. */
	colors: Record<Variant, Record<string, string>>;
	/** The colours used on PDF invoices: the light variant with the theme's invoice overrides. */
	invoice: Record<string, string>;
}

/** The theme file, in the current format or the old one-scheme format. */
interface ThemeFile {
	name?: unknown;
	description?: unknown;
	order?: unknown;
	light?: unknown;
	dark?: unknown;
	invoice?: unknown;
	// The old format:
	scheme?: unknown;
	extends?: unknown;
	colors?: unknown;
}

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const KEY = /^[a-z][a-z0-9-]{0,39}$/;
/** Colours end up inside a <style> element, so anything that could close a rule or tag is rejected. */
const VALUE = /^[#a-zA-Z0-9(),.%\s/-]{1,80}$/;

const builtInFiles = import.meta.glob<ThemeFile>('../themes/*.json', {
	eager: true,
	import: 'default'
});
const builtIns = new Map(
	Object.entries(builtInFiles).map(([file, theme]) => [path.basename(file, '.json'), theme])
);

function str(value: unknown, max = 200) {
	return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function isObject(value: unknown): value is Record<string, unknown> {
	return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function safeColor(value: unknown): string | null {
	const color = typeof value === 'string' ? value.trim() : '';
	// url() would let a theme make visitors' browsers fetch from another site.
	if (!VALUE.test(color) || color.includes('/*') || /url\s*\(/i.test(color)) return null;
	return color;
}

/** Reads a colour map, skipping anything unsafe. Skipped keys are collected in `problems`. */
function colorMap(value: unknown, source: string, problems: string[]): Record<string, string> {
	const out: Record<string, string> = {};
	if (!isObject(value)) return out;
	for (const [key, raw] of Object.entries(value)) {
		const color = safeColor(raw);
		if (!KEY.test(key) || color === null) {
			problems.push(`${source}: “${key}” was skipped (not a valid colour).`);
			continue;
		}
		out[key] = color;
	}
	return out;
}

function readSeeds(value: unknown, colors: Record<string, string>, variant: Variant): Seeds {
	const inferred = inferSeeds(colors, variant);
	if (!isObject(value)) return inferred;
	const pick = (key: keyof Seeds) => {
		const color = safeColor(value[key]);
		return color && parseColor(color) ? color : inferred[key];
	};
	return { bg: pick('bg'), text: pick('text'), accent: pick('accent') };
}

interface Parsed {
	name: string;
	description: string;
	order: number;
	sources: Record<Variant, VariantSource | null>;
	invoice: Record<string, string>;
}

/**
 * Reads a theme file. `parent` resolves `extends` in the old format; it returns the colours of a
 * theme's variant.
 */
function parseTheme(
	file: ThemeFile,
	id: string,
	problems: string[],
	parent: (id: string, variant: Variant) => Record<string, string> | undefined
): Parsed {
	const sources: Record<Variant, VariantSource | null> = { light: null, dark: null };
	if (file.colors !== undefined && file.light === undefined && file.dark === undefined) {
		// The old format: one scheme, optionally starting from another theme's colours.
		const variant: Variant = file.scheme === 'dark' ? 'dark' : 'light';
		const base = str(file.extends) ? parent(str(file.extends), variant) : undefined;
		const colors = { ...base, ...colorMap(file.colors, 'colors', problems) };
		const seeds = inferSeeds(colors, variant);
		sources[variant] = { seeds, colors: handSet(seeds, colors, variant) };
	} else {
		for (const variant of VARIANTS) {
			const value = file[variant];
			if (!isObject(value)) continue;
			const colors = colorMap(value.colors, `${variant}.colors`, problems);
			const seeds = readSeeds(value.seeds, colors, variant);
			sources[variant] = { seeds, colors: handSet(seeds, colors, variant) };
		}
	}
	return {
		name: str(file.name, 40) || id.charAt(0).toUpperCase() + id.slice(1).replace(/-/g, ' '),
		description: str(file.description),
		order: typeof file.order === 'number' ? file.order : 100,
		sources,
		invoice: colorMap(file.invoice, 'invoice', problems)
	};
}

function finish(id: string, parsed: Parsed, source: Theme['source']): Theme | null {
	const { sources } = parsed;
	const designed = VARIANTS.find((variant) => sources[variant]);
	if (!designed) return null;
	const other: Variant = designed === 'light' ? 'dark' : 'light';
	const colors = {} as Record<Variant, Record<string, string>>;
	colors[designed] = resolveVariant(sources[designed] as VariantSource, designed);
	colors[other] = sources[other]
		? resolveVariant(sources[other] as VariantSource, other)
		: resolveVariant(
				{ seeds: oppositeSeeds((sources[designed] as VariantSource).seeds, designed), colors: {} },
				other
			);
	return {
		id,
		name: parsed.name,
		description: parsed.description,
		order: parsed.order,
		source,
		sources,
		colors,
		invoice: { ...colors.light, ...parsed.invoice }
	};
}

/* ----------------------------------------------------------------- cache */

interface Cache {
	themes: Theme[];
	byId: Map<string, Theme>;
}

let cache: Cache | undefined;

function storedRows() {
	return all<{ id: string; data: string }>('SELECT id, data FROM themes');
}

function build(): Cache {
	const raw = new Map<string, { file: ThemeFile; source: Theme['source'] }>();
	const hidden = new Set(hiddenBuiltIns());
	for (const [id, file] of builtIns) {
		if (ID.test(id) && !hidden.has(id)) raw.set(id, { file, source: 'built-in' });
	}
	for (const row of storedRows()) {
		try {
			raw.set(row.id, {
				file: JSON.parse(row.data),
				source: builtIns.has(row.id) ? 'replaced' : 'custom'
			});
		} catch (error) {
			console.warn(`[gallery] Theme "${row.id}" ignored: ${(error as Error).message}`);
		}
	}

	const resolved = new Map<string, Theme | null>();
	const resolve = (id: string, trail: string[]): Theme | null => {
		if (resolved.has(id)) return resolved.get(id) ?? null;
		const entry = raw.get(id);
		if (!entry || trail.includes(id)) return null;
		const problems: string[] = [];
		const parsed = parseTheme(entry.file, id, problems, (parentId, variant) => {
			const legacy = !raw.has(parentId) ? LEGACY[parentId] : undefined;
			const parent = resolve(legacy?.id ?? parentId, [...trail, id]);
			return parent?.colors[legacy?.variant ?? variant];
		});
		for (const problem of problems) console.warn(`[gallery] Theme ${id}: ${problem}`);
		const theme = finish(id, parsed, entry.source);
		resolved.set(id, theme);
		return theme;
	};
	for (const id of raw.keys()) resolve(id, []);
	const themes = [...resolved.values()]
		.filter((theme): theme is Theme => theme !== null)
		.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
	return { themes, byId: new Map(themes.map((theme) => [theme.id, theme])) };
}

function current(): Cache {
	cache ??= build();
	return cache;
}

/** Forgets cached themes and pages, after a theme, a font or the database changes. */
export function resetThemes() {
	cache = undefined;
	appearance = undefined;
}

/* ---------------------------------------------------------------- lookup */

export function listThemes(): Theme[] {
	return current().themes;
}

function swatch(colors: Record<string, string>) {
	return {
		bg: colors.bg,
		surface: colors['bg-elevated'] ?? colors.bg,
		text: colors.text,
		muted: colors['text-muted'] ?? colors.text,
		border: colors.border ?? colors.text,
		accent: colors.highlight ?? colors.accent ?? colors.text
	};
}

export function summary(theme: Theme): ThemeSummary {
	return {
		id: theme.id,
		name: theme.name,
		description: theme.description,
		source: theme.source,
		generated: { light: !theme.sources.light, dark: !theme.sources.dark },
		swatch: { light: swatch(theme.colors.light), dark: swatch(theme.colors.dark) }
	};
}

export function themeSummaries(): ThemeSummary[] {
	return listThemes().map(summary);
}

export function hasTheme(id: string | null | undefined): boolean {
	return Boolean(id) && current().byId.has(id as string);
}

/** A theme by id, an old id's new theme, or the default theme. */
export function getTheme(id: string | null | undefined): Theme {
	const { byId, themes } = current();
	return (
		(id && byId.get(id)) ||
		(id && LEGACY[id] && byId.get(LEGACY[id].id)) ||
		byId.get(DEFAULT_THEME) ||
		themes[0]
	);
}

/** The variant a scheme shows when the device's preference isn't known (icons, widgets). */
export function defaultVariant(scheme: Scheme): Variant {
	return scheme === 'dark' ? 'dark' : 'light';
}

export function isScheme(value: unknown): value is Scheme {
	return value === 'system' || value === 'light' || value === 'dark';
}

/* ------------------------------------------------------------ appearance */

/** The settings that change how pages look, besides each page's theme. */
function appearanceSettings(settings: SiteSettings) {
	const { headingFont, bodyFont, radius, contrast, textSize, density, glass, photoGap, siteTitle } =
		settings;
	return { headingFont, bodyFont, radius, contrast, textSize, density, glass, photoGap, siteTitle };
}

interface Appearance {
	settings: SiteSettings;
	version: string;
	interfaceCss: string;
	fonts: string[];
	pages: Map<string, PageTheme>;
}

let appearance: Appearance | undefined;

const DENSITY = { compact: 0.7, comfortable: 1, spacious: 1.35 };

function currentAppearance(): Appearance {
	const settings = getSettings();
	// Settings are replaced, not changed, when saved, so a new object means new settings.
	if (appearance?.settings === settings) return appearance;
	const stamp = fontsStamp();
	const version = crypto
		.createHash('sha1')
		.update(
			JSON.stringify([
				listThemes().map((theme) => [theme.id, theme.colors]),
				appearanceSettings(settings),
				stamp
			])
		)
		.digest('hex')
		.slice(0, 10);
	const radius = Math.max(0, Math.min(16, settings.radius));
	const interfaceCss =
		fontCss(settings.headingFont, settings.bodyFont, version) +
		`\n:root{--radius:${radius}px;--radius-sm:${Math.round(radius * 0.6 * 10) / 10}px;` +
		`--text-scale:${Math.round((settings.textSize / 15) * 1000) / 1000};` +
		`--density:${DENSITY[settings.density] ?? 1};` +
		`--glass:${Math.max(0, Math.min(100, settings.glass)) / 100};` +
		`--photo-gap:${Math.max(0, Math.min(40, settings.photoGap))}px}`;
	const fonts = fontPreloads(settings.headingFont, settings.bodyFont);
	appearance = { settings, version, interfaceCss, fonts, pages: new Map() };
	return appearance;
}

/** Changes whenever how any page looks could have changed: themes, fonts or interface settings. */
export function appearanceVersion(): string {
	return currentAppearance().version;
}

function variantCss(colors: Record<string, string>, keys: string[], variant: Variant) {
	// A colour only one variant sets (like "highlight") is reset in the other, so its fallback applies.
	return (
		keys.map((key) => `--${key}:${colors[key] ?? 'initial'}`).join(';') + `;color-scheme:${variant}`
	);
}

/** The theme's colours for a scheme, as CSS on :root. */
export function themeColorCss(theme: Theme, scheme: Scheme, contrastPercent: number): string {
	const light = applyContrast(theme.colors.light, contrastPercent);
	const dark = applyContrast(theme.colors.dark, contrastPercent);
	const keys = [...new Set([...Object.keys(light), ...Object.keys(dark)])].sort();
	if (scheme === 'light') return `:root{${variantCss(light, keys, 'light')}}`;
	if (scheme === 'dark') return `:root{${variantCss(dark, keys, 'dark')}}`;
	return (
		`:root{${variantCss(light, keys, 'light')}}\n` +
		`@media (prefers-color-scheme: dark){:root{${variantCss(dark, keys, 'dark')}}}`
	);
}

/** The site icons, drawn in a theme's colours by site-icon.ts and served from /site/icon. */
export const ICON_FILES = ['favicon.svg', '180.png', '192.png', '512.png'] as const;
export type IconFile = (typeof ICON_FILES)[number];

/** Changes whenever the icons would look different: new colours, fonts or initials. */
export function iconVersion(): string {
	return `${appearanceVersion()}-${siteInitials(getSettings().siteTitle)}`;
}

/**
 * The URL of a theme's icon, versioned so browsers fetch it again when it changes. A `system`
 * favicon follows the device's appearance itself; PNGs can't, so they use the light variant.
 */
export function iconUrl(id: string | null | undefined, scheme: Scheme, file: IconFile): string {
	const variant = file === 'favicon.svg' ? scheme : defaultVariant(scheme);
	return `/site/icon/${getTheme(id).id}/${variant}/${file}?v=${iconVersion()}`;
}

/** What a page needs to show a theme in a scheme: its CSS, browser colours and icons. */
export function pageTheme(id: string | null | undefined, scheme: Scheme): PageTheme {
	const state = currentAppearance();
	const theme = getTheme(id);
	const key = `${theme.id}|${scheme}`;
	let page = state.pages.get(key);
	if (!page) {
		page = {
			id: theme.id,
			scheme,
			color: { light: theme.colors.light.bg, dark: theme.colors.dark.bg },
			css: themeColorCss(theme, scheme, state.settings.contrast) + '\n' + state.interfaceCss,
			fonts: state.fonts,
			icons: {
				favicon: iconUrl(theme.id, scheme, 'favicon.svg'),
				touch: iconUrl(theme.id, scheme, '180.png')
			}
		};
		state.pages.set(key, page);
	}
	return page;
}

export function sitePageTheme(): PageTheme {
	const settings = getSettings();
	return pageTheme(settings.theme, settings.scheme);
}

/** The admin area, in its own theme and scheme when it has them. */
export function adminPageTheme(): PageTheme {
	const settings = getSettings();
	return pageTheme(
		hasTheme(settings.adminTheme) ? settings.adminTheme : settings.theme,
		settings.adminScheme || settings.scheme
	);
}

/**
 * An album's pages, in the album's own theme and scheme where it has them, otherwise the site's
 * (also when its theme has since been deleted). Return it as the page's `theme` data, which
 * replaces the root layout's site theme in `page.data`.
 */
export function albumPageTheme(album: { theme: string | null; scheme: Scheme | null }): PageTheme {
	const settings = getSettings();
	return pageTheme(
		album.theme && hasTheme(album.theme) ? album.theme : settings.theme,
		album.scheme ?? settings.scheme
	);
}

/* ---------------------------------------------------------------- editing */

/** A theme as the editor works on it, or null if there's no such theme. */
export function themeDraft(id: string): ThemeDraft | null {
	const theme = current().byId.get(id);
	if (!theme) return null;
	const overrides = Object.fromEntries(
		Object.entries(theme.invoice).filter(([key, value]) => theme.colors.light[key] !== value)
	);
	return {
		name: theme.name,
		description: theme.description,
		light: theme.sources.light,
		dark: theme.sources.dark,
		invoice: overrides
	};
}

/** A theme as JSON in the current format. Generated variants are left out. */
function draftJson(draft: ThemeDraft, order?: number): string {
	const variant = (source: VariantSource | null) =>
		source ? { seeds: source.seeds, colors: source.colors } : undefined;
	const file = {
		name: draft.name,
		description: draft.description || undefined,
		order,
		light: variant(draft.light),
		dark: variant(draft.dark),
		invoice: Object.keys(draft.invoice).length ? draft.invoice : undefined
	};
	return JSON.stringify(file, null, '\t') + '\n';
}

/** A theme's file as JSON, for exporting. */
export function themeFileJson(id: string): string | null {
	const row = get<{ data: string }>('SELECT data FROM themes WHERE id = ?', id);
	if (row) return row.data;
	const builtIn = builtIns.get(id);
	if (!builtIn) return null;
	const { $schema: _schema, ...rest } = builtIn as ThemeFile & { $schema?: string };
	return JSON.stringify(rest, null, '\t') + '\n';
}

/** A theme id from a name or file name: “My Theme.json” → “my-theme”. */
export function themeIdFrom(name: string): string {
	return name
		.replace(/\.json$/i, '')
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 36);
}

/** An id based on `base` that no theme uses yet. */
export function freeThemeId(base: string): string {
	const start = themeIdFrom(base) || 'theme';
	const taken = (id: string) => current().byId.has(id) || builtIns.has(id);
	if (!taken(start)) return start;
	for (let n = 2; ; n++) if (!taken(`${start}-${n}`)) return `${start}-${n}`;
}

type Check<T> = ({ ok: true; warnings: string[] } & T) | { ok: false; error: string };

/** Checks a draft from the editor before it's saved. */
export function checkDraft(value: unknown): Check<{ draft: ThemeDraft }> {
	if (!isObject(value)) return { ok: false, error: 'The theme is missing.' };
	const warnings: string[] = [];
	const name = str(value.name, 40);
	if (!name) return { ok: false, error: 'Give the theme a name.' };
	const variant = (raw: unknown, which: Variant): VariantSource | null => {
		if (!isObject(raw)) return null;
		const colors = colorMap(raw.colors, which, warnings);
		const seeds = readSeeds(raw.seeds, colors, which);
		return { seeds, colors: handSet(seeds, colors, which) };
	};
	const light = variant(value.light, 'light');
	const dark = variant(value.dark, 'dark');
	if (!light && !dark) return { ok: false, error: 'A theme needs a light or a dark side.' };
	return {
		ok: true,
		warnings,
		draft: {
			name,
			description: str(value.description),
			light,
			dark,
			invoice: colorMap(value.invoice, 'invoice', warnings)
		}
	};
}

/** Saves a theme from the editor, as a new theme when `id` is null. Returns its id. */
export function saveTheme(id: string | null, draft: ThemeDraft): string {
	const existing = id ? current().byId.get(id) : undefined;
	const themeId = existing ? existing.id : freeThemeId(draft.name);
	const order = existing && existing.source !== 'built-in' ? existing.order : undefined;
	run(
		`INSERT INTO themes (id, data) VALUES (?, ?)
		 ON CONFLICT(id) DO UPDATE SET data = excluded.data,
		   updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
		themeId,
		draftJson(draft, order === 100 ? undefined : order)
	);
	resetThemes();
	return themeId;
}

/** Copies a theme under a new name. Returns the copy's id. */
export function duplicateTheme(id: string): string | null {
	const draft = themeDraft(id);
	if (!draft) return null;
	return saveTheme(null, { ...draft, name: `${draft.name} Copy`.slice(0, 40) });
}

/** Checks an imported theme file. */
export function checkThemeFile(text: string): Check<{ file: ThemeFile }> {
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch (error) {
		return { ok: false, error: `That isn’t valid JSON: ${(error as Error).message}` };
	}
	if (!isObject(parsed)) {
		return {
			ok: false,
			error: 'A theme file should be a JSON object, like the examples in the docs.'
		};
	}
	const file = parsed as ThemeFile;
	const warnings: string[] = [];
	const parent = str(file.extends);
	if (parent && !hasTheme(parent) && !LEGACY[parent]) {
		warnings.push(`“extends” names a theme that doesn’t exist: ${parent}.`);
	}
	const result = parseTheme(file, 'import', warnings, () => undefined);
	if (!result.sources.light && !result.sources.dark) {
		return {
			ok: false,
			error: 'The file has no colours. Add a “light” or “dark” object with “colors” or “seeds”.'
		};
	}
	return { ok: true, warnings, file };
}

/** Saves an imported file as it is. An existing theme with the same id is replaced. */
export function importTheme(id: string, text: string) {
	run(
		`INSERT INTO themes (id, data) VALUES (?, ?)
		 ON CONFLICT(id) DO UPDATE SET data = excluded.data,
		   updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
		id,
		text
	);
	resetThemes();
}

/** Deletes a theme made or imported here. A built-in theme it replaced comes back. */
/** Built-in themes the owner has deleted. They stay in the app and can be restored. */
export function hiddenBuiltIns(): string[] {
	const row = get<{ value: string }>(`SELECT value FROM settings WHERE key = 'hidden-themes'`);
	try {
		const ids = row ? JSON.parse(row.value) : [];
		return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string' && builtIns.has(id)) : [];
	} catch {
		return [];
	}
}

function setHiddenBuiltIns(ids: string[]) {
	run(
		`INSERT INTO settings (key, value) VALUES ('hidden-themes', ?)
		 ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
		JSON.stringify([...new Set(ids)])
	);
	resetThemes();
}

/** Brings back every deleted built-in theme. */
export function restoreBuiltIns() {
	setHiddenBuiltIns([]);
}

type DeleteResult = 'deleted' | 'not-found' | 'last';

/**
 * Deletes a theme. One made or imported here is removed (a built-in theme it replaced comes back);
 * a built-in theme is hidden until restored. The last remaining theme can't be deleted.
 */
export function deleteTheme(id: string): DeleteResult {
	const theme = current().byId.get(id);
	if (!theme) return 'not-found';
	if (current().themes.length <= 1 && theme.source !== 'replaced') return 'last';
	if (theme.source === 'built-in') {
		setHiddenBuiltIns([...hiddenBuiltIns(), id]);
		return 'deleted';
	}
	run('DELETE FROM themes WHERE id = ?', id);
	resetThemes();
	return 'deleted';
}

export function isThemeId(id: string) {
	return ID.test(id);
}
