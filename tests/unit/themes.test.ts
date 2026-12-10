import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import {
	contrast,
	ensureContrast,
	formatColor,
	normaliseColor,
	parseColor,
	toHex
} from '#lib/color.js';
import {
	applyContrast,
	DEFAULT_SEEDS,
	deriveColors,
	oppositeSeeds,
	VARIANTS
} from '#lib/theme-colors.js';
import {
	checkDraft,
	checkThemeFile,
	deleteTheme,
	duplicateTheme,
	getTheme,
	hasTheme,
	hiddenBuiltIns,
	importTheme,
	listThemes,
	pageTheme,
	restoreBuiltIns,
	themeDraft
} from '#lib/server/themes.js';
import { updateSettings } from '#lib/server/settings.js';

const BUILT_IN_DIR = path.resolve('src/lib/themes');
const builtInIds = fs
	.readdirSync(BUILT_IN_DIR)
	.filter((file) => file.endsWith('.json') && file !== 'theme.schema.json')
	.map((file) => file.replace(/\.json$/, ''));

/** What every colour that reaches a page's <style> must look like. */
const SAFE_COLOR =
	/^(#[0-9a-f]{3,8}|rgba?\([\d.,\s%]+\)|hsla?\([\d.,\s%deg]+\)|initial|transparent)$/i;

describe('colour parsing', () => {
	test.each([
		['#fff', '#ffffff'],
		['#FFFFFF', '#ffffff'],
		['#11223380', 'rgba(17, 34, 51, 0.502)'],
		['rgb(255, 0, 0)', '#ff0000'],
		['rgba(0 0 0 / 50%)', 'rgba(0, 0, 0, 0.5)'],
		['hsl(120, 100%, 50%)', '#00ff00']
	])('%s → %s', (input, output) => {
		expect(formatColor(parseColor(input)!)).toBe(output);
	});

	test.each(['', 'red', '#12', '#12345', 'rgb(1,2)', 'url(x)', 'expression(alert(1))'])(
		'rejects %s',
		(input) => {
			expect(parseColor(input)).toBeNull();
		}
	);

	test('toHex and normaliseColor', () => {
		expect(toHex('rgba(255, 0, 0, 0.2)')).toBe('#ff0000');
		expect(toHex('nope', '#123456')).toBe('#123456');
		expect(normaliseColor(' #ABC ')).toBe('#aabbcc');
	});

	test('contrast ratios match WCAG', () => {
		const black = parseColor('#000')!;
		const white = parseColor('#fff')!;
		expect(contrast(black, white)).toBeCloseTo(21, 0);
		expect(contrast(white, white)).toBeCloseTo(1, 5);
	});

	test('ensureContrast makes a colour readable', () => {
		const bg = parseColor('#f6f1e8')!;
		const faint = parseColor('#e0d8cc')!;
		expect(contrast(ensureContrast(faint, bg, 4.5), bg)).toBeGreaterThanOrEqual(4.5);
	});
});

describe('derived colours', () => {
	test.each(VARIANTS)('the default %s seeds give readable text and status colours', (variant) => {
		const colors = deriveColors(DEFAULT_SEEDS[variant], variant);
		const bg = parseColor(colors.bg)!;
		for (const key of ['text', 'danger', 'warning', 'success']) {
			expect(contrast(parseColor(colors[key])!, bg), key).toBeGreaterThanOrEqual(4.5);
		}
		for (const value of Object.values(colors)) expect(value).toMatch(SAFE_COLOR);
	});

	test('a monochrome theme has no highlight; a coloured accent does', () => {
		expect(deriveColors(DEFAULT_SEEDS.light, 'light').highlight).toBeUndefined();
		expect(deriveColors({ ...DEFAULT_SEEDS.light, accent: '#2255cc' }, 'light').highlight).toBe(
			'#2255cc'
		);
	});

	test('the opposite side of a theme is readable', () => {
		const seeds = { bg: '#f4efe6', text: '#1f2a24', accent: '#2f6b4f' };
		const dark = oppositeSeeds(seeds, 'light');
		expect(contrast(parseColor(dark.text)!, parseColor(dark.bg)!)).toBeGreaterThanOrEqual(7);
		expect(contrast(parseColor(dark.accent)!, parseColor(dark.bg)!)).toBeGreaterThanOrEqual(4.5);
		const light = oppositeSeeds(dark, 'dark');
		expect(contrast(parseColor(light.text)!, parseColor(light.bg)!)).toBeGreaterThanOrEqual(7);
	});

	test('the contrast setting moves muted text towards the background or the ink', () => {
		const colors = deriveColors(DEFAULT_SEEDS.light, 'light');
		const bg = parseColor(colors.bg)!;
		const muted = (percent: number) =>
			contrast(parseColor(applyContrast(colors, percent)['text-muted'])!, bg);
		expect(applyContrast(colors, 100)).toBe(colors);
		expect(muted(50)).toBeLessThan(muted(100));
		expect(muted(150)).toBeGreaterThan(muted(100));
	});
});

describe('built-in themes', () => {
	test('are all loaded', () => {
		expect(builtInIds.length).toBeGreaterThan(0);
		for (const id of builtInIds) expect(hasTheme(id), id).toBe(true);
	});

	test.each(builtInIds)('%s passes the import check', (id) => {
		const text = fs.readFileSync(path.join(BUILT_IN_DIR, `${id}.json`), 'utf8');
		const result = checkThemeFile(text);
		expect(result.ok).toBe(true);
		if (result.ok) expect(result.warnings).toEqual([]);
	});

	test.each(builtInIds)('%s has readable text on both sides', (id) => {
		const theme = getTheme(id);
		for (const variant of VARIANTS) {
			const colors = theme.colors[variant];
			const ratio = contrast(parseColor(colors.text)!, parseColor(colors.bg)!);
			expect(ratio, `${id} ${variant}`).toBeGreaterThanOrEqual(4.5);
		}
	});

	test('unknown and legacy ids fall back sensibly', () => {
		expect(getTheme('no-such-theme').id).toBe('harbour');
		expect(getTheme('light').id).toBe('paper');
		expect(getTheme(null).id).toBe('harbour');
	});
});

describe('page CSS', () => {
	test('a fixed scheme sets one side; system adds a media query', () => {
		expect(pageTheme('paper', 'light').css).toContain('color-scheme:light');
		expect(pageTheme('paper', 'light').css).not.toContain('prefers-color-scheme');
		expect(pageTheme('paper', 'system').css).toContain('@media (prefers-color-scheme: dark)');
	});

	test('an imported theme can’t break out of the page’s <style>', async () => {
		const evil = '#fff;}</style><script>alert(1)</script><style>';
		const file = JSON.stringify({
			name: 'Evil</style>',
			light: { colors: { bg: evil, text: 'red;background:url(https://evil.example)' } },
			dark: { seeds: { bg: evil, text: '#fff', accent: 'expression(alert(1))' } }
		});
		const check = checkThemeFile(file);
		if (check.ok) await importTheme('evil', file);
		for (const scheme of ['light', 'dark', 'system'] as const) {
			const css = pageTheme(check.ok ? 'evil' : 'paper', scheme).css;
			expect(css).not.toMatch(/<\/?(style|script)/i);
			expect(css).not.toContain('evil.example');
			expect(css).not.toContain('expression(');
		}
	});

	test('font names can’t inject CSS either', async () => {
		await updateSettings({
			headingFont: "x'}</style><script>alert(1)</script>",
			bodyFont: 'inter'
		});
		const css = pageTheme('paper', 'light').css;
		expect(css).not.toMatch(/<\/?(style|script)/i);
		await updateSettings({ headingFont: 'playfair-display' });
	});
});

describe('editing themes', () => {
	test('a draft needs a name and a side', () => {
		expect(checkDraft(null).ok).toBe(false);
		expect(checkDraft({ name: '', light: {} }).ok).toBe(false);
		expect(checkDraft({ name: 'Only Name' }).ok).toBe(false);
		expect(checkDraft({ name: 'Ok', light: { seeds: DEFAULT_SEEDS.light } }).ok).toBe(true);
	});

	test('broken files are refused with a reason', () => {
		expect(checkThemeFile('{nope')).toMatchObject({ ok: false });
		expect(checkThemeFile('[]')).toMatchObject({ ok: false });
		expect(checkThemeFile('{"name":"Empty"}')).toMatchObject({ ok: false });
	});

	test('duplicating a built-in makes an editable copy', async () => {
		const id = (await duplicateTheme('paper'))!;
		expect(id).not.toBe('paper');
		expect(themeDraft(id)?.name).toBe('Paper Copy');
		expect(getTheme(id).source).not.toBe('built-in');
	});

	test('deleting a built-in hides it until restored; the last theme stays', async () => {
		expect(await deleteTheme('harbour')).toBe('deleted');
		expect(hasTheme('harbour')).toBe(false);
		expect(hiddenBuiltIns()).toContain('harbour');
		await restoreBuiltIns();
		expect(hasTheme('harbour')).toBe(true);

		const results = [];
		for (const theme of listThemes()) results.push(await deleteTheme(theme.id));
		expect(results.at(-1)).toBe('last');
		expect(listThemes()).toHaveLength(1);
		await restoreBuiltIns();
	});
});
