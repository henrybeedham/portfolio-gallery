import { publicSettings } from '#lib/server/settings.js';
import { storageCsp } from '#lib/server/storage/index.js';
import { sitePageTheme } from '#lib/server/themes.js';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals }) => {
	const settings = publicSettings();
	return {
		settings,
		// The admin layout and album pages return their own `theme`, which replaces this one.
		theme: sitePageTheme(),
		isAdmin: locals.isAdmin,
		// The storage origins in this response's CSP (hooks.server.ts); see +layout.svelte.
		storageCsp: storageCsp(locals.isAdmin).key
	};
};
