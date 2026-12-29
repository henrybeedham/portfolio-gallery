/** Turning parts of the app off (Settings → Features): the settings, routes, MCP and widgets. */
import { afterEach, describe, expect, test } from 'vitest';
import { ALL_FEATURES, FEATURES, featuresFromForm, parseFeatures } from '#lib/features.js';
import { stageOf } from '#lib/job-stage.js';
import { shownKind } from '#lib/widget-kinds.js';
import { dashboard } from '#lib/server/dashboard.js';
import { disabledFeatureFor, featureForPath } from '#lib/server/features.js';
import { handleMcp } from '#lib/server/mcp.js';
import { availableTools } from '#lib/server/mcp-tools.js';
import { searchIndex } from '#lib/server/search.js';
import { getSettings, updateSettings } from '#lib/server/settings.js';
import { saveSetting } from '#lib/server/snapshot.js';
import type { Booking } from '#lib/types.js';
import { makeAlbum, makeBooking, makeInvoice } from './helpers.js';

afterEach(async () => {
	await updateSettings({ features: ALL_FEATURES });
});

describe('the setting', () => {
	test('starts with everything on, and ignores unknown or broken values', () => {
		expect(parseFeatures(undefined)).toEqual(ALL_FEATURES);
		expect(parseFeatures({ jobs: false, sparkles: true, invoices: 'no' })).toEqual({
			...ALL_FEATURES,
			jobs: false
		});
	});

	test('reads a form of switches', () => {
		const form = new FormData();
		form.set('jobs', 'on');
		form.set('mcp', 'on');
		const features = featuresFromForm(form);
		expect(FEATURES.filter((feature) => features[feature])).toEqual(['jobs', 'mcp']);
	});

	test('takes Enquiries from the enquiry form switch it replaced', async () => {
		const { features: _features, ...rest } = getSettings();
		await saveSetting('site', JSON.stringify({ ...rest, enquiryForm: false }));
		expect(getSettings().features).toEqual({ ...ALL_FEATURES, enquiries: false });
		await saveSetting('site', JSON.stringify({ ...rest, enquiryForm: true }));
		expect(getSettings().features.enquiries).toBe(true);
		// Once saved, Features wins.
		await updateSettings({ features: { ...ALL_FEATURES, enquiries: false } });
		expect(getSettings().features.enquiries).toBe(false);
	});
});

describe('routes', () => {
	test.each([
		['/admin/jobs', 'jobs'],
		['/admin/jobs/12', 'jobs'],
		['/admin/api/bookings/3', 'jobs'],
		['/site/calendar/abc.ics', 'jobs'],
		['/admin/invoices/tax-year', 'invoices'],
		['/admin/api/invoices/1/pdf', 'invoices'],
		['/admin/enquiries', 'enquiries'],
		['/admin/api/enquiries', 'enquiries'],
		['/admin/analytics', 'analytics'],
		['/api/lightroom/albums', 'lightroom'],
		['/admin/lightroom/plugin.zip', 'lightroom'],
		['/admin/app', 'app'],
		['/admin/api/app', 'app'],
		['/api/app/v1/albums/3', 'app'],
		['/api/widget', 'widgets'],
		['/admin/api/widgets', 'widgets'],
		['/mcp', 'mcp'],
		['/oauth/token', 'mcp'],
		['/admin/oauth/authorize', 'mcp'],
		['/.well-known/oauth-protected-resource/mcp', 'mcp'],
		['/.well-known/openid-configuration', 'mcp']
	])('%s belongs to %s', (path, feature) => {
		expect(featureForPath(path)).toBe(feature);
	});

	test.each([
		'/',
		'/admin',
		'/admin/albums',
		'/admin/api/jobs/4',
		'/admin/settings',
		'/admin/jobsite',
		'/jobs',
		'/site/view'
	])('%s belongs to no feature', (path) => {
		expect(featureForPath(path)).toBeNull();
	});

	test('only the features that are off are closed', async () => {
		expect(disabledFeatureFor('/admin/jobs')).toBeNull();
		await updateSettings({ features: { ...ALL_FEATURES, jobs: false } });
		expect(disabledFeatureFor('/admin/jobs')).toBe('jobs');
		expect(disabledFeatureFor('/admin/invoices')).toBeNull();
	});

	test('the iPhone app can still sign in while MCP is off', async () => {
		await updateSettings({ features: { ...ALL_FEATURES, mcp: false } });
		expect(disabledFeatureFor('/mcp')).toBe('mcp');
		expect(disabledFeatureFor('/oauth/register')).toBe('mcp');
		expect(disabledFeatureFor('/oauth/token')).toBeNull();
		expect(disabledFeatureFor('/admin/oauth/authorize')).toBeNull();
		await updateSettings({ features: { ...ALL_FEATURES, mcp: false, app: false } });
		expect(disabledFeatureFor('/oauth/token')).toBe('mcp');
	});
});

describe('without jobs or invoices', () => {
	test('the dashboard and search leave them out', async () => {
		const job = await makeBooking({ title: 'Hidden Shoot' });
		await makeInvoice({ bookingIds: [job.id], billToName: 'Hidden Client' });
		await makeAlbum({ title: 'Seen Gallery' });
		await updateSettings({ features: { ...ALL_FEATURES, jobs: false, invoices: false } });

		const board = await dashboard();
		expect(board.comingUp).toEqual([]);
		expect(board.attention.overdue).toEqual([]);
		expect(board.attention.invoice).toEqual([]);
		expect(board.money.outstanding).toBe(0);

		const kinds = new Set((await searchIndex()).map((entry) => entry.kind));
		expect([...kinds]).toEqual(['gallery']);
	});

	test('a job is done once delivered', () => {
		const job = {
			status: 'confirmed',
			upcoming: false,
			delivered: true,
			payment: 'not-invoiced'
		} as Booking;
		expect(stageOf(job)).toBe('invoice');
		expect(stageOf(job, false)).toBe('done');
		expect(stageOf({ ...job, payment: 'overdue' } as Booking, false)).toBe('done');
	});
});

describe('MCP', () => {
	test('offers only the tools for features that are on', async () => {
		const names = (features = getSettings().features) =>
			availableTools(features).map((tool) => tool.name);
		expect(names()).toContain('list_invoices');

		const off = { ...ALL_FEATURES, jobs: false, invoices: false, enquiries: false };
		expect(names(off).filter((name) => /job|invoice|enquir|billing/.test(name))).toEqual([]);
		expect(names(off)).toContain('list_albums');
		const create = availableTools(off).find((tool) => tool.name === 'create_album')!;
		expect(create.inputSchema.properties).not.toHaveProperty('job');

		await updateSettings({ features: off });
		const reply = (await handleMcp(
			{ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_jobs' } },
			{ origin: 'https://example.com' }
		)) as { error?: { message: string } };
		expect(reply.error?.message).toMatch(/Unknown tool/);
		const overview = (await handleMcp(
			{ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_overview' } },
			{ origin: 'https://example.com' }
		)) as { result: { structuredContent: Record<string, unknown> } };
		expect(overview.result.structuredContent).not.toHaveProperty('money');
		expect(overview.result.structuredContent).not.toHaveProperty('comingUp');
	});
});

describe('widgets', () => {
	test('a kind whose feature is off shows the nearest that’s on', () => {
		const all = { jobs: true, invoices: true };
		expect(shownKind('overview', all)).toBe('overview');
		expect(shownKind('overview', { jobs: true, invoices: false })).toBe('jobs');
		expect(shownKind('overview', { jobs: false, invoices: true })).toBe('money');
		expect(shownKind('overview', { jobs: false, invoices: false })).toBe('activity');
		expect(shownKind('money', { jobs: true, invoices: false })).toBe('activity');
		expect(shownKind('todo', { jobs: true, invoices: false })).toBe('todo');
		expect(shownKind('todo', { jobs: false, invoices: false })).toBe('activity');
	});
});
