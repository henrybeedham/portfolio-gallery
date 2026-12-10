import { fail, redirect } from '@sveltejs/kit';
import { createAlbum } from '#lib/server/albums.js';
import { parseAlbumForm } from '#lib/server/album-form.js';
import { requireAdmin } from '#lib/server/guard.js';
import { getBooking, linkAlbum } from '#lib/server/bookings.js';
import { defaultExpiresAt, getSettings } from '#lib/server/settings.js';
import { getTheme, hasTheme, themeSummaries } from '#lib/server/themes.js';
import { slugify } from '#lib/utils.js';
import type { Actions, PageServerLoad } from './$types';

/** ?job=<id> starts the album from a job and links them once it's created. */
async function jobFrom(url: URL) {
	const id = getSettings().features.jobs ? Number(url.searchParams.get('job')) : 0;
	return id ? await getBooking(id) : undefined;
}

export const load: PageServerLoad = async ({ locals, url }) => {
	requireAdmin(locals);
	const settings = getSettings();
	const job = await jobFrom(url);
	return {
		origin: url.origin,
		job: job ? { id: job.id, title: job.title } : null,
		themes: themeSummaries(),
		siteTheme: getTheme(settings.theme).id,
		siteScheme: settings.scheme,
		defaults: {
			title: job?.title ?? '',
			slug: job ? slugify(job.title) : '',
			description: settings.defaultDescription,
			albumDate: '',
			isPublic: settings.defaultPublic,
			showOnHome: settings.defaultShowOnHome,
			passwordEnabled: false,
			expiresAt: '',
			theme: hasTheme(settings.defaultAlbumTheme) ? settings.defaultAlbumTheme : '',
			scheme: settings.defaultAlbumScheme,
			layout: settings.defaultLayout,
			sortOrder: settings.defaultSort,
			sectionsCollapsed: false
		}
	};
};

export const actions: Actions = {
	default: async ({ request, locals, url }) => {
		requireAdmin(locals);
		const result = await parseAlbumForm(await request.formData());
		if (!result.ok) return fail(400, { error: result.error, field: result.field ?? null });
		const id = await createAlbum({
			...result.input,
			expiresAt: result.input.expiresAt ?? defaultExpiresAt()
		});
		const job = await jobFrom(url);
		if (job) await linkAlbum(job.id, id);
		redirect(303, `/admin/albums/${id}`);
	}
};
