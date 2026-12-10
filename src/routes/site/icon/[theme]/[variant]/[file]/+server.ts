import { error } from '@sveltejs/kit';
import { iconPng, iconSvg } from '#lib/server/site-icon.js';
import {
	ICON_FILES,
	getTheme,
	hasTheme,
	iconVersion,
	isScheme,
	type IconFile
} from '#lib/server/themes.js';
import type { RequestHandler } from './$types';

/**
 * A theme's icon in one variant: `favicon.svg`, or a square PNG at 180, 192 or 512 pixels (see
 * `iconUrl`). The favicon can also be `system`, which follows the device's appearance.
 */
export const GET: RequestHandler = async ({ params, url }) => {
	const file = params.file as IconFile;
	const variant = params.variant;
	if (!ICON_FILES.includes(file) || !hasTheme(params.theme) || !isScheme(variant)) {
		error(404, 'Not found');
	}
	if (variant === 'system' && file !== 'favicon.svg') error(404, 'Not found');
	const theme = getTheme(params.theme);
	const current = url.searchParams.get('v') === iconVersion();
	const headers = {
		'content-type': file.endsWith('.svg') ? 'image/svg+xml' : 'image/png',
		// A versioned URL never changes; anything else is checked again soon.
		'cache-control': current ? 'public, max-age=31536000, immutable' : 'public, max-age=300'
	};
	if (file === 'favicon.svg') return new Response(await iconSvg(theme, variant, true), { headers });
	const png = await iconPng(theme, variant === 'dark' ? 'dark' : 'light', Number.parseInt(file));
	return new Response(new Uint8Array(png), { headers });
};
