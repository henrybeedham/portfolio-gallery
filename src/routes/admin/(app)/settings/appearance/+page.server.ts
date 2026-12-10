import { requireAdmin } from '#lib/server/guard.js';
import { getInvoiceSettings } from '#lib/server/billing.js';
import { albumThemeCounts } from '#lib/server/albums.js';
import { listFonts } from '#lib/server/fonts.js';
import { getSettings } from '#lib/server/settings.js';
import { getTheme, hasTheme, hiddenBuiltIns, themeSummaries } from '#lib/server/themes.js';
import { plural } from '#lib/utils.js';
import type { PageServerLoad } from './$types';

/** What uses each theme (the site, the admin, new invoices, albums), so deleting one can say. */
async function themesInUse() {
	const settings = getSettings();
	const uses: Record<string, string[]> = {};
	const add = (id: string, use: string) => (uses[id] ??= []).push(use);
	add(getTheme(settings.theme).id, 'the site');
	if (hasTheme(settings.adminTheme)) add(settings.adminTheme, 'the admin');
	if (settings.features.invoices) add(getTheme(getInvoiceSettings().style).id, 'new invoices');
	if (hasTheme(settings.defaultAlbumTheme)) add(settings.defaultAlbumTheme, 'new albums');
	for (const [id, count] of await albumThemeCounts()) {
		if (hasTheme(id)) add(id, plural(count, 'album'));
	}
	return Object.fromEntries(
		Object.entries(uses).map(([id, list]) => [
			id,
			list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0]
		])
	);
}

export const load: PageServerLoad = async ({ locals, depends }) => {
	requireAdmin(locals);
	depends('admin:appearance');
	const settings = getSettings();
	return {
		appearance: {
			theme: getTheme(settings.theme).id,
			scheme: settings.scheme,
			adminTheme: hasTheme(settings.adminTheme) ? settings.adminTheme : '',
			adminScheme: settings.adminScheme,
			headingFont: settings.headingFont,
			bodyFont: settings.bodyFont,
			radius: settings.radius,
			contrast: settings.contrast,
			textSize: settings.textSize,
			density: settings.density,
			glass: settings.glass,
			photoGap: settings.photoGap
		},
		hiddenBuiltIns: hiddenBuiltIns().length,
		themes: themeSummaries(),
		fonts: listFonts(),
		inUse: await themesInUse()
	};
};
