/**
 * Every address of the iPhone app's API, under /api/app/v1. Nearly all of them are the admin's own
 * loads, actions and endpoints; see adapt.ts for how they're used here.
 */
import { error } from '@sveltejs/kit';
import { listApiTokens, revokeApiToken, revokeAppTokens } from '#lib/server/api-tokens.js';
import { siteSession } from '#lib/server/app-site.js';
import { fontForApp } from '#lib/server/fonts.js';
import { publicSettings } from '#lib/server/settings.js';
import { widgetData } from '#lib/server/widget.js';
import type { Feature } from '#lib/features.js';
import { submit, view, type Handler } from './adapt.js';

import * as dashboard from '../../../admin/(app)/+page.server.js';
import * as albums from '../../../admin/(app)/albums/+page.server.js';
import * as album from '../../../admin/(app)/albums/[id]/+page.server.js';
import * as newAlbum from '../../../admin/(app)/albums/new/+page.server.js';
import * as analytics from '../../../admin/(app)/analytics/+page.server.js';
import * as enquiries from '../../../admin/(app)/enquiries/+page.server.js';
import * as invoices from '../../../admin/(app)/invoices/+page.server.js';
import * as invoice from '../../../admin/(app)/invoices/[id]/+page.server.js';
import * as newInvoice from '../../../admin/(app)/invoices/new/+page.server.js';
import * as invoiceSettings from '../../../admin/(app)/invoices/settings/+page.server.js';
import * as taxYear from '../../../admin/(app)/invoices/tax-year/+page.server.js';
import * as jobs from '../../../admin/(app)/jobs/+page.server.js';
import * as job from '../../../admin/(app)/jobs/[id]/+page.server.js';
import * as calendar from '../../../admin/(app)/jobs/calendar/+page.server.js';
import * as newJob from '../../../admin/(app)/jobs/new/+page.server.js';
import * as lightroom from '../../../admin/(app)/lightroom/+page.server.js';
import * as pluginZip from '../../../admin/(app)/lightroom/plugin.zip/+server.js';
import * as mcp from '../../../admin/(app)/mcp/+page.server.js';
import * as settings from '../../../admin/(app)/settings/+page.server.js';
import * as appearance from '../../../admin/(app)/settings/appearance/+page.server.js';
import * as themeEditor from '../../../admin/(app)/settings/appearance/themes/[id]/+page.server.js';
import * as backups from '../../../admin/(app)/settings/backups/+page.server.js';
import * as errors from '../../../admin/(app)/settings/errors/+page.server.js';
import * as features from '../../../admin/(app)/settings/features/+page.server.js';
import * as storage from '../../../admin/(app)/settings/storage/+page.server.js';
import * as updates from '../../../admin/(app)/settings/updates/+page.server.js';
import * as widgets from '../../../admin/(app)/widgets/+page.server.js';
import * as accountApi from '../../../admin/api/account/+server.js';
import * as albumApi from '../../../admin/api/albums/[id]/+server.js';
import * as uploadApi from '../../../admin/api/albums/[id]/upload/+server.js';
import * as uploadBlobApi from '../../../admin/api/albums/[id]/upload/blob/+server.js';
import * as uploadDirectApi from '../../../admin/api/albums/[id]/upload/direct/+server.js';
import * as appearanceApi from '../../../admin/api/appearance/+server.js';
import * as backupsApi from '../../../admin/api/backups/+server.js';
import * as backupApi from '../../../admin/api/backups/[name]/+server.js';
import * as everythingApi from '../../../admin/api/backups/everything/+server.js';
import * as backupUploadApi from '../../../admin/api/backups/upload/+server.js';
import * as jobApi from '../../../admin/api/bookings/[id]/+server.js';
import * as calendarApi from '../../../admin/api/bookings/calendar/+server.js';
import * as enquiriesApi from '../../../admin/api/enquiries/+server.js';
import * as errorsApi from '../../../admin/api/errors/+server.js';
import * as fontsApi from '../../../admin/api/fonts/+server.js';
import * as fontApi from '../../../admin/api/fonts/[id]/+server.js';
import * as invoicesApi from '../../../admin/api/invoices/+server.js';
import * as invoiceApi from '../../../admin/api/invoices/[id]/+server.js';
import * as pdfApi from '../../../admin/api/invoices/[id]/pdf/+server.js';
import * as previewApi from '../../../admin/api/invoices/preview/+server.js';
import * as previewPdfApi from '../../../admin/api/invoices/preview/[token]/+server.js';
import * as taxYearApi from '../../../admin/api/invoices/tax-year/+server.js';
import * as tasksApi from '../../../admin/api/jobs/[id]/+server.js';
import * as lightroomApi from '../../../admin/api/lightroom/+server.js';
import * as mcpApi from '../../../admin/api/mcp/+server.js';
import * as passkeysApi from '../../../admin/api/passkeys/+server.js';
import * as pushApi from '../../../admin/api/push/+server.js';
import * as searchApi from '../../../admin/api/search/+server.js';
import * as storageApi from '../../../admin/api/storage/+server.js';
import * as themesApi from '../../../admin/api/themes/+server.js';
import * as themeApi from '../../../admin/api/themes/[id]/+server.js';
import * as updatesApi from '../../../admin/api/updates/+server.js';
import * as widgetsApi from '../../../admin/api/widgets/+server.js';
import * as home from '../../../+page.server.js';
import * as gallery from '../../../[slug]/+page.server.js';
import * as galleryDownload from '../../../[slug]/download/+server.js';
import * as galleryPhotos from '../../../[slug]/photos/+server.js';

export interface Route {
	method: 'GET' | 'POST' | 'PUT' | 'DELETE';
	/** With `:name` for a parameter, which the handler gets in `params`. */
	path: string;
	handler: Handler;
	/** Gone while this feature is off (Settings → Features). */
	feature?: Feature;
}

// An endpoint is typed for its own route's parameters; its path here has the same ones.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const as = (endpoint: (event: any) => Response | Promise<Response>): Handler => endpoint;

/** What an endpoint at `/admin/api/invoices/preview` answers, with the address made one of these. */
const previewInvoice: Handler = async (event) => {
	const { url } = await (await as(previewApi.POST)(event)).json();
	return Response.json({ path: url.replace('/admin/api/', '') });
};

const typeface: Handler = async (event) => {
	const weight = Math.min(900, Math.max(100, Number(event.url.searchParams.get('weight')) || 400));
	const font = await fontForApp(event.params.id ?? '', weight);
	if (!font) error(404, 'Font not found');
	return new Response(new Uint8Array(font), {
		headers: { 'content-type': 'application/octet-stream', 'cache-control': 'private, no-store' }
	});
};

/** The devices signed in to the app; `current` is the one asking. */
const devices: Handler = async ({ locals }) =>
	Response.json({
		devices: (await listApiTokens('app')).map((device) => ({
			...device,
			current: device.id === locals.appToken
		}))
	});

const changeDevices: Handler = async ({ request, locals }) => {
	const body = await request.json().catch(() => null);
	if (body?.action === 'revoke') await revokeApiToken(Number(body.id), 'app');
	else if (body?.action === 'revoke-others') await revokeAppTokens(locals.appToken);
	else error(400, 'Unknown action');
	return Response.json({ ok: true });
};

/** The homepage, with the words on it, which the website's own layout loads. */
const homepage: Handler = (event) =>
	view(async (page) => ({ ...((await home.load(page)) as object), settings: publicSettings() }))(
		event
	);

const signOut: Handler = async ({ locals }) => {
	if (locals.appToken) await revokeApiToken(locals.appToken, 'app');
	return Response.json({ ok: true });
};

const on =
	(method: Route['method']) =>
	(path: string, handler: Handler, feature?: Feature): Route => ({
		method,
		path,
		handler,
		feature
	});
const GET = on('GET');
const POST = on('POST');
const PUT = on('PUT');
const DELETE = on('DELETE');

/** The first match wins, so `albums/new` comes before `albums/:id`. */
export const ROUTES: Route[] = [
	GET('session', async ({ url }) => Response.json(await siteSession(url.origin))),
	DELETE('session', signOut),
	GET('devices', devices),
	POST('devices', changeDevices),
	GET('dashboard', view(dashboard.load)),
	GET('search', as(searchApi.GET)),
	GET('tasks/:id', as(tasksApi.GET)),
	GET('summary', async ({ url }) => Response.json(await widgetData(url.origin))),

	GET('albums', view(albums.load)),
	GET('albums/new', view(newAlbum.load)),
	POST('albums', submit(newAlbum.actions)),
	GET('albums/:id', view(album.load)),
	PUT('albums/:id', submit(album.actions)),
	POST('albums/:id', as(albumApi.POST)),
	DELETE('albums/:id', as(albumApi.DELETE)),
	POST('albums/:id/upload', as(uploadApi.POST)),
	POST('albums/:id/upload/direct', as(uploadDirectApi.POST)),
	POST('albums/:id/upload/blob', as(uploadBlobApi.POST)),

	GET('jobs', view(jobs.load), 'jobs'),
	GET('jobs/new', view(newJob.load), 'jobs'),
	GET('jobs/calendar', view(calendar.load), 'jobs'),
	POST('jobs/calendar', as(calendarApi.POST), 'jobs'),
	POST('jobs', submit(newJob.actions), 'jobs'),
	GET('jobs/:id', view(job.load), 'jobs'),
	PUT('jobs/:id', submit(job.actions), 'jobs'),
	POST('jobs/:id', as(jobApi.POST), 'jobs'),
	DELETE('jobs/:id', as(jobApi.DELETE), 'jobs'),

	GET('enquiries', view(enquiries.load), 'enquiries'),
	POST('enquiries', as(enquiriesApi.POST), 'enquiries'),

	GET('invoices', view(invoices.load), 'invoices'),
	GET('invoices/new', view(newInvoice.load), 'invoices'),
	GET('invoices/settings', view(invoiceSettings.load), 'invoices'),
	POST('invoices/settings', submit(invoiceSettings.actions), 'invoices'),
	GET('invoices/tax-year', view(taxYear.load), 'invoices'),
	GET('invoices/tax-year/csv', as(taxYearApi.GET), 'invoices'),
	POST('invoices/preview', previewInvoice, 'invoices'),
	GET('invoices/preview/:token', as(previewPdfApi.GET), 'invoices'),
	POST('invoices', as(invoicesApi.POST), 'invoices'),
	GET('invoices/:id', view(invoice.load), 'invoices'),
	POST('invoices/:id', as(invoiceApi.POST), 'invoices'),
	DELETE('invoices/:id', as(invoiceApi.DELETE), 'invoices'),
	GET('invoices/:id/pdf', as(pdfApi.GET), 'invoices'),

	GET('analytics', view(analytics.load), 'analytics'),

	GET('settings', view(settings.load)),
	POST('settings', submit(settings.actions)),
	POST('account', as(accountApi.POST)),
	POST('passkeys', as(passkeysApi.POST)),
	POST('push', as(pushApi.POST)),
	GET('features', view(features.load)),
	POST('features', submit(features.actions)),
	GET('appearance', view(appearance.load)),
	POST('appearance', as(appearanceApi.POST)),
	POST('themes', as(themesApi.POST)),
	GET('themes/:id', view(themeEditor.load)),
	GET('themes/:id/file', as(themeApi.GET)),
	POST('fonts', as(fontsApi.POST)),
	GET('fonts/:id/file', typeface),
	POST('fonts/:id', as(fontApi.POST)),
	DELETE('fonts/:id', as(fontApi.DELETE)),
	GET('storage', view(storage.load)),
	POST('storage', as(storageApi.POST)),
	GET('backups', view(backups.load)),
	POST('backups', as(backupsApi.POST)),
	POST('backups/upload', as(backupUploadApi.POST)),
	GET('backups/everything', as(everythingApi.GET)),
	GET('backups/:name', as(backupApi.GET)),
	GET('updates', view(updates.load)),
	POST('updates', as(updatesApi.POST)),
	GET('errors', view(errors.load)),
	POST('errors', as(errorsApi.POST)),

	GET('lightroom', view(lightroom.load), 'lightroom'),
	POST('lightroom', as(lightroomApi.POST), 'lightroom'),
	GET('lightroom/plugin.zip', as(pluginZip.GET), 'lightroom'),
	GET('mcp', view(mcp.load), 'mcp'),
	POST('mcp', as(mcpApi.POST), 'mcp'),
	GET('widgets', view(widgets.load), 'widgets'),
	POST('widgets', as(widgetsApi.POST), 'widgets'),

	// The public pages, for looking at the site in the app. `?preview` is as a visitor.
	GET('home', homepage),
	POST('home', submit(home.actions), 'enquiries'),
	GET('galleries/:slug', view(gallery.load)),
	POST('galleries/:slug', submit(gallery.actions)),
	GET('galleries/:slug/photos', as(galleryPhotos.GET)),
	GET('galleries/:slug/download', as(galleryDownload.GET))
];

/** The route for a method and path, with its parameters. */
export function findRoute(method: string, path: string) {
	const parts = path.split('/');
	for (const route of ROUTES) {
		if (route.method !== method) continue;
		const pattern = route.path.split('/');
		if (pattern.length !== parts.length) continue;
		const params: Record<string, string> = {};
		const matches = pattern.every((part, i) => {
			if (!part.startsWith(':')) return part === parts[i];
			params[part.slice(1)] = parts[i];
			return parts[i] !== '';
		});
		if (matches) return { route, params };
	}
	return null;
}
