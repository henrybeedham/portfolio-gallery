import { error } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/guard.js';
import {
	checkThemeFile,
	importTheme,
	isThemeId,
	listThemes,
	themeIdFrom
} from '#lib/server/themes.js';
import type { RequestHandler } from './$types';

const MAX_BYTES = 64 * 1024;

/** Imports one or more theme files (form field “themes”). The file name becomes the theme's id. */
export const POST: RequestHandler = async ({ request, locals }) => {
	requireAdmin(locals);
	const form = await request.formData().catch(() => null);
	const files = (form?.getAll('themes') ?? []).filter((f): f is File => f instanceof File);
	if (!files.length) error(400, 'Choose one or more .json theme files.');
	if (files.length > 20) error(400, 'Import at most 20 themes at a time.');

	const known = new Map(listThemes().map((theme) => [theme.id, theme.source]));
	const saved: { id: string; file: string; replaced: boolean; warnings: string[] }[] = [];
	const failed: { file: string; error: string }[] = [];

	for (const file of files) {
		if (!file.name.toLowerCase().endsWith('.json')) {
			failed.push({ file: file.name, error: 'Only .json files can be imported.' });
			continue;
		}
		if (file.size > MAX_BYTES) {
			failed.push({ file: file.name, error: 'The file is too big for a theme (64 KB at most).' });
			continue;
		}
		const id = themeIdFrom(file.name);
		if (!isThemeId(id)) {
			failed.push({
				file: file.name,
				error: 'Name the file with letters and numbers, e.g. plum.json.'
			});
			continue;
		}
		const text = await file.text();
		const check = checkThemeFile(text);
		if (!check.ok) {
			failed.push({ file: file.name, error: check.error });
			continue;
		}
		await importTheme(id, text);
		saved.push({ id, file: file.name, replaced: known.has(id), warnings: check.warnings });
	}
	return Response.json({ saved, failed });
};
