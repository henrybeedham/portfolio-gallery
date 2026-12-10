import { error } from '@sveltejs/kit';
import { all } from '#lib/server/db.js';
import { requireAdmin } from '#lib/server/guard.js';
import { getTheme, themeDraft } from '#lib/server/themes.js';
import { DEFAULT_SEEDS } from '#lib/theme-colors.js';
import type { ThemeDraft } from '#lib/types.js';
import type { PageServerLoad } from './$types';

/** A few recent photos, so the preview shows real pictures in the theme. */
async function samplePhotos() {
	return (
		await all<{ key: string; version: number; width: number; height: number }>(
			`SELECT key, version, width, height FROM photos ORDER BY id DESC LIMIT 6`
		)
	).map((p) => ({ key: p.key, v: p.version, w: p.width, h: p.height }));
}

export const load: PageServerLoad = async ({ params, locals }) => {
	requireAdmin(locals);
	const photos = await samplePhotos();
	if (params.id === 'new') {
		const draft: ThemeDraft = {
			name: '',
			description: '',
			light: { seeds: { ...DEFAULT_SEEDS.light, accent: '#8a5a3c' }, colors: {} },
			dark: null,
			invoice: {}
		};
		return { id: null, draft, builtIn: false, photos };
	}
	const draft = themeDraft(params.id);
	if (!draft) error(404, 'Theme not found');
	return { id: params.id, draft, builtIn: getTheme(params.id).source === 'built-in', photos };
};
