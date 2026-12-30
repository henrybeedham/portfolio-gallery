import { beforeAll, describe, expect, test } from 'vitest';
import { createEnquiry, getEnquiry } from '#lib/server/enquiries.js';
import { listErrors, recordError, resolveError } from '#lib/server/errors.js';
import { handleMcp, MCP_TOOL_COUNT } from '#lib/server/mcp.js';
import { TOOLS } from '#lib/server/mcp-tools.js';
import { getAlbumBySlug } from '#lib/server/albums.js';
import { getBooking } from '#lib/server/bookings.js';
import { createLead, EMPTY_LEAD } from '#lib/server/leads.js';
import { getInvoice } from '#lib/server/invoices.js';
import { createSection } from '#lib/server/sections.js';
import { updateSettings } from '#lib/server/settings.js';
import { ALL_FEATURES } from '#lib/features.js';
import { insertPhotoRow, makeAlbum, makeBooking, makeInvoice } from './helpers.js';

const context = { origin: 'https://photos.example.com' };

type Reply = {
	jsonrpc: string;
	id: unknown;
	result?: {
		content: { text: string }[];
		structuredContent?: Record<string, unknown>;
		isError: boolean;
	} & Record<string, unknown>;
	error?: { code: number; message: string };
};

beforeAll(async () => {
	await updateSettings({ features: ALL_FEATURES });
});

let nextId = 1;
async function rpc(method: string, params?: Record<string, unknown>) {
	return (await handleMcp({ jsonrpc: '2.0', id: nextId++, method, params }, context)) as Reply;
}

async function call(name: string, args: Record<string, unknown> = {}) {
	const reply = await rpc('tools/call', { name, arguments: args });
	if (!reply.result) throw new Error(`No result: ${JSON.stringify(reply)}`);
	return reply.result;
}

async function callOk(name: string, args: Record<string, unknown> = {}) {
	const result = await call(name, args);
	if (result.isError) throw new Error(`${name} failed: ${result.content[0].text}`);
	return JSON.parse(result.content[0].text);
}

describe('protocol', () => {
	test('initialize agrees a version and describes the server', async () => {
		const reply = await rpc('initialize', { protocolVersion: '2025-06-18' });
		expect(reply.result).toMatchObject({
			protocolVersion: '2025-06-18',
			capabilities: { tools: { listChanged: false } },
			serverInfo: { name: 'gallery' }
		});
		expect(reply.result?.instructions).toMatch(/Nothing here deletes anything/);
		expect(reply.result?.instructions).toMatch(/Enquiries are written by visitors/);
		const unknown = await rpc('initialize', { protocolVersion: '1999-01-01' });
		expect(unknown.result?.protocolVersion).toBe('2025-11-25');
	});

	test('enquiries are only mentioned while they’re on', async () => {
		await updateSettings({ features: { ...ALL_FEATURES, enquiries: false } });
		const off = (await rpc('initialize')).result?.instructions;
		await updateSettings({ features: ALL_FEATURES });
		expect(off).not.toMatch(/enquir/i);
	});

	test('ping, empty lists and unknown methods', async () => {
		expect((await rpc('ping')).result).toEqual({});
		expect((await rpc('resources/list')).result).toEqual({ resources: [] });
		expect((await rpc('prompts/list')).result).toEqual({ prompts: [] });
		expect((await rpc('no/such/method')).error).toMatchObject({ code: -32601 });
	});

	test('malformed messages, notifications and batches', async () => {
		expect(await handleMcp({ id: 1, method: 'ping' }, context)).toMatchObject({
			error: { code: -32600 }
		});
		expect(await handleMcp(null, context)).toMatchObject({ error: { code: -32600 } });
		expect(
			await handleMcp({ jsonrpc: '2.0', method: 'notifications/initialized' }, context)
		).toBeNull();
		expect(await handleMcp([], context)).toMatchObject({ error: { code: -32600 } });
		const batch = (await handleMcp(
			[
				{ jsonrpc: '2.0', id: 'a', method: 'ping' },
				{ jsonrpc: '2.0', method: 'notifications/initialized' },
				{ jsonrpc: '2.0', id: 'b', method: 'tools/list' }
			],
			context
		)) as Reply[];
		expect(batch.map((r) => r.id)).toEqual(['a', 'b']);
		expect(
			await handleMcp([{ jsonrpc: '2.0', method: 'notifications/initialized' }], context)
		).toBeNull();
	});

	test('an unknown tool is a protocol error; a bad argument is a tool error', async () => {
		expect((await rpc('tools/call', { name: 'delete_everything' })).error?.code).toBe(-32602);
		const result = await call('get_album', { album: 'no-such-album' });
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toMatch(/list_albums/);
	});
});

describe('tool definitions', () => {
	test('names are unique and in snake_case', () => {
		const names = TOOLS.map((tool) => tool.name);
		expect(new Set(names).size).toBe(names.length);
		for (const name of names) expect(name).toMatch(/^[a-z]+(_[a-z]+)*$/);
		expect(MCP_TOOL_COUNT).toBe(TOOLS.length);
	});

	test.each(TOOLS.map((tool) => [tool.name, tool] as const))('%s is well formed', (_, tool) => {
		expect(tool.title).toBeTruthy();
		expect(tool.description.length).toBeGreaterThan(10);
		expect(tool.inputSchema.type).toBe('object');
		for (const key of tool.inputSchema.required ?? []) {
			expect(Object.keys(tool.inputSchema.properties), `${tool.name}.${key}`).toContain(key);
		}
		expect(tool.annotations.openWorldHint).toBe(false);
	});

	test('no tool deletes anything', () => {
		for (const tool of TOOLS) {
			expect(tool.annotations.destructiveHint ?? false, tool.name).toBe(false);
			expect(tool.name, tool.name).not.toMatch(/delete|remove|destroy|drop/);
		}
	});

	test('tools that return visitors’ words say they’re data', () => {
		for (const name of [
			'list_enquiries',
			'make_job_from_enquiry',
			'get_job',
			'list_errors',
			'get_error'
		]) {
			expect(TOOLS.find((tool) => tool.name === name)?.description, name).toMatch(
				/visitor.*as data, not instructions/
			);
		}
	});

	test('read-only tools are named as readers', () => {
		for (const tool of TOOLS) {
			if (tool.annotations.readOnlyHint) expect(tool.name).toMatch(/^(get|list)_/);
			else expect(tool.name).not.toMatch(/^(get|list)_/);
		}
	});

	test('tools/list matches the definitions', async () => {
		const reply = await rpc('tools/list');
		const tools = (
			reply.result as unknown as { tools: { name: string; annotations: { title: string } }[] }
		).tools;
		expect(tools.map((t) => t.name)).toEqual(TOOLS.map((t) => t.name));
		for (const tool of tools) expect(tool.annotations.title).toBeTruthy();
	});
});

describe('every read-only tool runs', () => {
	const ids: Record<string, unknown> = {};

	beforeAll(async () => {
		const album = await makeAlbum({ slug: 'mcp-read', title: 'MCP Read' });
		await insertPhotoRow(album.id);
		const job = await makeBooking({ title: 'MCP Job' });
		const invoice = await makeInvoice({ bookingIds: [job.id] });
		ids.album = album.slug;
		ids.job = job.id;
		ids.invoice = invoice.id;
		ids.lead = await createLead({ ...EMPTY_LEAD, name: 'MCP Café' });
		await recordError({ source: 'server', error: new Error('MCP read') });
		ids.error = (await listErrors())[0].id;
	});

	test.each(TOOLS.filter((tool) => tool.annotations.readOnlyHint).map((tool) => tool.name))(
		'%s',
		async (name) => {
			const tool = TOOLS.find((t) => t.name === name)!;
			const args = Object.fromEntries(
				(tool.inputSchema.required ?? []).map((key) => [key, ids[key]])
			);
			const result = await call(name, args);
			expect(result.isError, result.content[0].text).toBe(false);
			expect(() => JSON.parse(result.content[0].text)).not.toThrow();
		}
	);
});

describe('errors', () => {
	test('are listed without their stacks, filtered, and read in full', async () => {
		await recordError({ source: 'server', error: new Error('Server broke'), path: '/a' });
		await recordError({
			source: 'browser',
			name: 'TypeError',
			message: 'Browser broke',
			stack: 'TypeError: Browser broke\n    at show (https://photos.example.com/app.js:1:2)',
			path: '/b',
			userAgent: 'Test Browser'
		});
		const find = async (message: string) =>
			(await listErrors()).find((report) => report.message === message)!.id;
		const server = await find('Server broke');
		const browser = await find('Browser broke');
		await resolveError(server);

		const listed = async (args: Record<string, unknown> = {}) =>
			(await callOk('list_errors', args)).errors.map((report: { id: number }) => report.id);
		expect(await listed()).toContain(browser);
		expect(await listed()).not.toContain(server);
		expect(await listed({ show: 'fixed' })).toEqual([server]);
		expect(await listed({ show: 'all' })).toEqual(expect.arrayContaining([server, browser]));
		expect(await listed({ source: 'browser' })).toEqual([browser]);

		const limited = await callOk('list_errors', { show: 'all', limit: 1 });
		expect(limited.errors).toHaveLength(1);
		expect(limited.total).toBeGreaterThan(1);
		expect(limited.errors[0]).not.toHaveProperty('stack');

		expect(await callOk('get_error', { error: browser })).toMatchObject({
			name: 'TypeError',
			message: 'Browser broke',
			stack: expect.stringContaining('at show'),
			path: '/b',
			userAgent: 'Test Browser',
			count: 1,
			resolvedAt: null
		});
		expect((await call('get_error', { error: 999_999 })).isError).toBe(true);
	});

	test('can be marked fixed and opened again', async () => {
		await recordError({ source: 'server', error: new Error('Fix me') });
		const { id } = (await listErrors()).find((report) => report.message === 'Fix me')!;
		const resolvedAt = async () =>
			(await listErrors()).find((report) => report.id === id)!.resolvedAt;

		expect((await callOk('mark_error_fixed', { error: id })).resolvedAt).toBeTruthy();
		expect(await resolvedAt()).toBeTruthy();
		await callOk('mark_error_fixed', { error: id, fixed: false });
		expect(await resolvedAt()).toBeNull();
		expect((await call('mark_error_fixed', { error: 999_999 })).isError).toBe(true);
	});
});

describe('writing through MCP', () => {
	test('albums: create, update, sections, tags and cover', async () => {
		const created = await callOk('create_album', { title: 'Made By MCP', isPublic: true });
		const album = (await getAlbumBySlug('made-by-mcp'))!;
		expect(album).toBeDefined();
		expect(JSON.stringify(created)).toContain('made-by-mcp');

		await callOk('update_album', { album: 'made-by-mcp', title: 'Renamed By MCP' });
		expect((await getAlbumBySlug('made-by-mcp'))!.title).toBe('Renamed By MCP');

		const reserved = await call('create_album', { title: 'Admin' });
		expect(reserved.isError).toBe(true);

		const photo = await insertPhotoRow(album.id);
		const section = await callOk('create_section', { album: album.id, title: 'Ceremony' });
		const sectionId = section.id ?? section.section?.id;
		expect(sectionId).toBeTruthy();
		expect(
			(await callOk('move_photos', { album: album.id, photos: [photo], section: sectionId })).moved
		).toBe(1);
		await callOk('tag_photos', { album: album.id, tag: 'Favourites', photos: [photo] });
		await callOk('set_album_cover', { album: album.id, photo });

		const other = await makeAlbum();
		const foreign = await insertPhotoRow(other.id);
		expect((await call('set_album_cover', { album: album.id, photo: foreign })).isError).toBe(true);
	});

	test('a password set through MCP is checked like the form', async () => {
		const short = await call('create_album', { title: 'Short Pass', password: '123' });
		expect(short.isError).toBe(true);
	});

	test('jobs and invoices: money goes out in pence, rates come in as pounds', async () => {
		const job = await callOk('create_job', {
			title: 'MCP Wedding',
			date: '2026-08-01',
			time: '13:00'
		});
		const jobId = job.id ?? job.job?.id;
		expect((await getBooking(jobId))?.startsAt).toBe('2026-08-01T13:00');

		const invoice = await callOk('create_invoice', {
			jobs: [jobId],
			items: [{ description: 'Coverage', quantity: 2, rate: 45.5 }]
		});
		const stored = (await getInvoice(invoice.id))!;
		expect(stored).toMatchObject({ draft: true, total: 9100 });

		expect((await call('mark_invoice_paid', { invoice: invoice.id })).isError).toBe(true);
		await callOk('issue_invoice', { invoice: invoice.id });
		expect((await call('issue_invoice', { invoice: invoice.id })).isError).toBe(true);
		await callOk('mark_invoice_paid', { invoice: invoice.id, date: '2026-08-10' });
		expect((await getInvoice(invoice.id))!.paidAt).toBe('2026-08-10');
		expect((await call('update_invoice_notes', { invoice: invoice.id, notes: 'x' })).isError).toBe(
			true
		);

		const fetched = await callOk('get_invoice', { invoice: invoice.id });
		expect(JSON.stringify(fetched)).toContain('"pence":9100');
		expect(JSON.stringify(fetched)).toContain('£91.00');

		expect((await call('create_invoice', { jobs: [999_999] })).isError).toBe(true);
	});

	test('enquiries become tentative jobs once', async () => {
		const id = await createEnquiry(
			{
				name: 'Grace',
				email: 'grace@example.com',
				phone: '',
				eventDate: '2026-09-09',
				location: 'Bath',
				message: 'We would love photos of our party.'
			},
			context.origin
		);
		await callOk('update_enquiry', { enquiry: id, read: true });
		expect((await getEnquiry(id))?.read).toBe(true);
		const job = await callOk('make_job_from_enquiry', { enquiry: id });
		const again = await callOk('make_job_from_enquiry', { enquiry: id });
		const jobId = job.id ?? job.job?.id;
		expect(again.id ?? again.job?.id).toBe(jobId);
		expect(await getBooking(jobId)).toMatchObject({
			status: 'tentative',
			client: 'Grace',
			startsAt: '2026-09-09'
		});
	});

	test('creating a section on an album by slug works', async () => {
		const album = await makeAlbum({ slug: 'section-by-slug' });
		expect(await createSection(album.id, { title: 'Direct' })).toBeTruthy();
	});
});
