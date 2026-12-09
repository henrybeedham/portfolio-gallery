import { error } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/guard.js';
import { addFontFile, type FontUploadResult } from '#lib/server/fonts.js';
import { resetThemes } from '#lib/server/themes.js';
import type { RequestHandler } from './$types';

const MAX_BYTES = 10 * 1024 * 1024;

/** Uploads font files (form field “fonts”). Files of the same family are grouped into one font. */
export const POST: RequestHandler = async ({ request, locals }) => {
	requireAdmin(locals);
	const form = await request.formData().catch(() => null);
	const files = (form?.getAll('fonts') ?? []).filter((f): f is File => f instanceof File);
	if (!files.length) error(400, 'Choose one or more font files.');
	if (files.length > 12) error(400, 'Upload at most 12 font files at a time.');

	const saved: FontUploadResult[] = [];
	const failed: { file: string; error: string }[] = [];
	for (const file of files) {
		if (file.size > MAX_BYTES) {
			failed.push({ file: file.name, error: 'The file is too big for a font (10 MB at most).' });
			continue;
		}
		try {
			saved.push(addFontFile(file.name, Buffer.from(await file.arrayBuffer())));
		} catch (problem) {
			failed.push({ file: file.name, error: (problem as Error).message });
		}
	}
	if (saved.length) resetThemes();
	return Response.json({ saved, failed });
};
