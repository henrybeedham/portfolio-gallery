import { error } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/guard.js';
import { hasFont } from '#lib/server/fonts.js';
import { getSettings, updateSettings } from '#lib/server/settings.js';
import {
	checkDraft,
	deleteTheme,
	duplicateTheme,
	hasTheme,
	isScheme,
	listThemes,
	restoreBuiltIns,
	saveTheme
} from '#lib/server/themes.js';
import { DENSITIES, type Density, type SiteSettings } from '#lib/types.js';
import type { RequestHandler } from './$types';

const clamp = (value: unknown, min: number, max: number) => {
	const n = Math.round(Number(value));
	return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
};

/** The appearance settings a request may change, checked. Anything not valid is left out. */
function appearancePatch(raw: Record<string, unknown>): Partial<SiteSettings> {
	const patch: Partial<SiteSettings> = {};
	if (typeof raw.theme === 'string' && hasTheme(raw.theme)) patch.theme = raw.theme;
	if (isScheme(raw.scheme)) patch.scheme = raw.scheme;
	if (raw.adminTheme === '' || (typeof raw.adminTheme === 'string' && hasTheme(raw.adminTheme))) {
		patch.adminTheme = raw.adminTheme;
	}
	if (raw.adminScheme === '' || isScheme(raw.adminScheme)) patch.adminScheme = raw.adminScheme;
	if (typeof raw.headingFont === 'string' && hasFont(raw.headingFont)) {
		patch.headingFont = raw.headingFont;
	}
	if (typeof raw.bodyFont === 'string' && hasFont(raw.bodyFont)) patch.bodyFont = raw.bodyFont;
	const radius = 'radius' in raw ? clamp(raw.radius, 0, 16) : null;
	if (radius !== null) patch.radius = radius;
	const contrast = 'contrast' in raw ? clamp(raw.contrast, 50, 150) : null;
	if (contrast !== null) patch.contrast = contrast;
	const textSize = 'textSize' in raw ? clamp(raw.textSize, 14, 18) : null;
	if (textSize !== null) patch.textSize = textSize;
	if (DENSITIES.includes(raw.density as Density)) patch.density = raw.density as Density;
	const photoGap = 'photoGap' in raw ? clamp(raw.photoGap, 0, 40) : null;
	if (photoGap !== null) patch.photoGap = photoGap;
	const glass = 'glass' in raw ? clamp(raw.glass, 0, 100) : null;
	if (glass !== null) patch.glass = glass;
	return patch;
}

export const POST: RequestHandler = async ({ request, locals }) => {
	requireAdmin(locals);
	const body = await request.json().catch(() => null);
	switch (body?.action) {
		case 'settings': {
			const patch = appearancePatch(body.patch ?? {});
			if (!Object.keys(patch).length) error(400, 'Nothing to change.');
			await updateSettings(patch);
			return Response.json({ ok: true });
		}
		case 'save-theme': {
			const id = typeof body.id === 'string' && hasTheme(body.id) ? body.id : null;
			const check = checkDraft(body.draft);
			if (!check.ok) error(400, check.error);
			return Response.json({ id: await saveTheme(id, check.draft), warnings: check.warnings });
		}
		case 'duplicate-theme': {
			const id = await duplicateTheme(String(body.id ?? ''));
			if (!id) error(404, 'Theme not found');
			return Response.json({ id });
		}
		case 'delete-theme': {
			const id = String(body.id ?? '');
			const result = await deleteTheme(id);
			if (result === 'not-found') error(404, 'Theme not found');
			if (result === 'last') error(400, 'The site needs at least one theme.');
			// Anything still naming it falls back on its own (getTheme), but the settings shouldn't
			// keep pointing at a theme that's gone.
			const settings = getSettings();
			if (!hasTheme(id)) {
				const patch: Partial<SiteSettings> = {};
				if (settings.theme === id) patch.theme = listThemes()[0].id;
				if (settings.adminTheme === id) patch.adminTheme = '';
				if (settings.defaultAlbumTheme === id) patch.defaultAlbumTheme = '';
				if (Object.keys(patch).length) await updateSettings(patch);
			}
			return Response.json({ ok: true });
		}
		case 'restore-built-ins':
			await restoreBuiltIns();
			return Response.json({ ok: true });
		default:
			error(400, 'Unknown action');
	}
};
