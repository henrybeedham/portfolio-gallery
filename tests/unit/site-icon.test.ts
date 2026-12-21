import { expect, test } from 'vitest';
import { updateSettings } from '#lib/server/settings.js';
import { iconPng, iconSvg } from '#lib/server/site-icon.js';
import { getTheme } from '#lib/server/themes.js';

test('the HB monogram uses the selected theme in both variants and in PNGs', async () => {
	await updateSettings({ siteTitle: 'Henry Beedham Photography' });
	const theme = getTheme('harbour');
	const svg = await iconSvg(theme, 'system', true);

	expect(svg).toContain(`.t{fill:${theme.colors.light.accent}}`);
	expect(svg).toContain(`.t{fill:${theme.colors.dark.accent}}`);
	expect(svg).toContain('@media (prefers-color-scheme: dark)');
	expect(svg).toContain('fill-rule="evenodd"');
	expect(svg).not.toContain('stroke');

	const png = await iconPng(theme, 'dark', 180);
	expect(png.readUInt32BE(16)).toBe(180);
	expect(png.readUInt32BE(20)).toBe(180);

	await updateSettings({ siteTitle: 'Jane Doe Photography' });
	const generic = await iconSvg(theme, 'dark', true);
	expect(generic).toContain(`.t{fill:${theme.colors.dark.text}}`);
	expect(generic).toMatch(/fill-rule="nonzero" d="M[^"]+"/);
});
