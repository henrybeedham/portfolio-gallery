/**
 * The token-based APIs (Lightroom, widgets, MCP with its OAuth sign-in), the calendar feed and
 * invoices, over HTTP.
 */
import crypto from 'node:crypto';
import { beforeAll, describe, expect, test } from 'vitest';
import { makePhoto } from '../fixtures/images.js';
import { admin, Client, uploadFile } from './client.js';

let owner: Client;
const tokens: Record<'full' | 'widget' | 'mcp', string> = { full: '', widget: '', mcp: '' };

beforeAll(async () => {
	owner = await admin();
	const make = async (path: string) => {
		const response = await owner.json(path, { action: 'create-token', name: 'Integration' });
		expect(response.status).toBe(200);
		return ((await response.json()) as { token: string }).token;
	};
	tokens.full = await make('/admin/api/lightroom');
	tokens.widget = await make('/admin/api/widgets');
	tokens.mcp = await make('/admin/api/mcp');
});

/** A client that sends a bearer token and no cookies. */
function bearer(token: string) {
	const client = new Client();
	return {
		client,
		get: (path: string) => client.get(path, { authorization: `Bearer ${token}` }),
		json: (path: string, body: unknown) =>
			client.fetch(path, {
				method: 'POST',
				origin: null,
				body: JSON.stringify(body),
				headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }
			})
	};
}

describe('Lightroom API', () => {
	test('needs a full token', async () => {
		expect((await new Client().get('/api/lightroom')).status).toBe(401);
		expect((await bearer(tokens.widget).get('/api/lightroom')).status).toBe(401);
		expect((await bearer(tokens.mcp).get('/api/lightroom')).status).toBe(401);
		expect((await bearer('gal_wrong').get('/api/lightroom')).status).toBe(401);
		const ok = await bearer(tokens.full).get('/api/lightroom');
		expect(ok.status).toBe(200);
		expect(await ok.json()).toMatchObject({
			api: 1,
			plugin: expect.stringMatching(/^[0-9a-f]{12}$/)
		});
	});

	test('an admin session alone isn’t enough', async () => {
		expect((await owner.get('/api/lightroom')).status).toBe(401);
	});

	test('publishes a collection: create an album, upload, republish in place', async () => {
		const lr = bearer(tokens.full);
		const created = await lr.json('/api/lightroom/albums', {
			action: 'create',
			title: 'From Lightroom',
			isPublic: false
		});
		expect(created.status).toBe(200);
		const { album } = (await created.json()) as {
			album: { id: number; slug: string; isPublic: boolean };
		};
		expect(album).toMatchObject({ slug: 'from-lightroom', isPublic: false });

		const upload = (name: string, headers: Record<string, string> = {}) =>
			makePhoto({ caption: name }).then((data) =>
				uploadFile(lr.client, album.id, name, data, {
					path: `/api/lightroom/albums/${album.id}/photos`,
					headers: { authorization: `Bearer ${tokens.full}`, ...headers }
				})
			);

		const first = await upload('DSC_0001.jpg', { 'x-render-fingerprint': 'a'.repeat(32) });
		expect(first.status).toBe(200);
		const { photo } = (await first.json()) as { photo: { id: number; url: string } };
		expect(photo.url).toContain('/from-lightroom/photo/');

		const replaced = await upload('DSC_0001-edit.jpg', { 'x-replace-photo': String(photo.id) });
		expect(((await replaced.json()) as { photo: { id: number } }).photo.id).toBe(photo.id);

		const listed = await lr.get(`/api/lightroom/albums/${album.id}`);
		expect(((await listed.json()) as { album: { count: number } }).album.count).toBe(1);

		const renamed = await lr.json(`/api/lightroom/albums/${album.id}`, {
			action: 'rename',
			title: 'Renamed In Lightroom'
		});
		expect(((await renamed.json()) as { album: { title: string } }).album.title).toBe(
			'Renamed In Lightroom'
		);
	});

	test('can’t replace a photo in another album', async () => {
		const lr = bearer(tokens.full);
		const a = (
			(await (
				await lr.json('/api/lightroom/albums', { action: 'create', title: 'LR A' })
			).json()) as { album: { id: number } }
		).album;
		const b = (
			(await (
				await lr.json('/api/lightroom/albums', { action: 'create', title: 'LR B' })
			).json()) as { album: { id: number } }
		).album;
		const send = (albumId: number, headers: Record<string, string> = {}) =>
			makePhoto().then((data) =>
				uploadFile(lr.client, albumId, 'x.jpg', data, {
					path: `/api/lightroom/albums/${albumId}/photos`,
					headers: { authorization: `Bearer ${tokens.full}`, ...headers }
				})
			);
		const inA = ((await (await send(a.id)).json()) as { photo: { id: number } }).photo.id;
		const intoB = (
			(await (await send(b.id, { 'x-replace-photo': String(inA) })).json()) as {
				photo: { id: number };
			}
		).photo.id;
		expect(intoB).not.toBe(inA);
	});

	test('the plugin download is a ZIP for signed-in admins', async () => {
		const response = await owner.get('/admin/lightroom/plugin.zip');
		expect(response.status).toBe(200);
		const zip = Buffer.from(await response.arrayBuffer());
		expect(zip.subarray(0, 2).toString()).toBe('PK');
		expect(zip.includes(Buffer.from('GalleryPublisher.lrplugin/Info.lua'))).toBe(true);
	});
});

describe('widget API', () => {
	test('any token can read it (it’s the least any token may do); nothing else can', async () => {
		expect((await new Client().get('/api/widget')).status).toBe(401);
		expect((await bearer('gal_wrong').get('/api/widget')).status).toBe(401);
		expect((await owner.get('/api/widget')).status).toBe(401);
		for (const token of [tokens.widget, tokens.full, tokens.mcp]) {
			const response = await bearer(token).get('/api/widget');
			expect(response.status).toBe(200);
			expect(response.headers.get('cache-control')).toBe('no-store');
			expect(await response.json()).toBeTypeOf('object');
		}
	});
});

describe('MCP', () => {
	const rpc = (token: string, body: unknown) => bearer(token).json('/mcp', body);

	test('without a token, points the client at OAuth', async () => {
		const response = await new Client().fetch('/mcp', {
			method: 'POST',
			origin: null,
			body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
			headers: { 'content-type': 'application/json' }
		});
		expect(response.status).toBe(401);
		expect(response.headers.get('www-authenticate')).toMatch(
			/^Bearer resource_metadata="http:\/\/127\.0\.0\.1:\d+\/\.well-known\/oauth-protected-resource\/mcp"/
		);
	});

	test('widget tokens can’t use it; MCP and full tokens can', async () => {
		expect((await rpc(tokens.widget, { jsonrpc: '2.0', id: 1, method: 'ping' })).status).toBe(401);
		for (const token of [tokens.mcp, tokens.full]) {
			const response = await rpc(token, { jsonrpc: '2.0', id: 1, method: 'ping' });
			expect(await response.json()).toEqual({ jsonrpc: '2.0', id: 1, result: {} });
		}
	});

	test('speaks JSON-RPC over POST only', async () => {
		const tools = await rpc(tokens.mcp, { jsonrpc: '2.0', id: 2, method: 'tools/list' });
		expect(
			((await tools.json()) as { result: { tools: unknown[] } }).result.tools.length
		).toBeGreaterThan(10);

		const overview = await rpc(tokens.mcp, {
			jsonrpc: '2.0',
			id: 3,
			method: 'tools/call',
			params: { name: 'get_overview', arguments: {} }
		});
		expect(((await overview.json()) as { result: { isError: boolean } }).result.isError).toBe(
			false
		);

		const note = await rpc(tokens.mcp, { jsonrpc: '2.0', method: 'notifications/initialized' });
		expect(note.status).toBe(202);

		const broken = await bearer(tokens.mcp).client.fetch('/mcp', {
			method: 'POST',
			origin: null,
			body: '{not json',
			headers: { 'content-type': 'application/json', authorization: `Bearer ${tokens.mcp}` }
		});
		expect(broken.status).toBe(400);
		expect(await broken.json()).toMatchObject({ error: { code: -32700 } });

		expect((await bearer(tokens.mcp).get('/mcp')).status).toBe(405);
	});

	test('an app can sign in with OAuth and PKCE, and gets an MCP token', async () => {
		const visitor = new Client();
		const resource = await (await visitor.get('/.well-known/oauth-protected-resource/mcp')).json();
		expect(resource.resource).toMatch(/\/mcp$/);
		const server = await (await visitor.get('/.well-known/oauth-authorization-server')).json();
		expect(server.code_challenge_methods_supported).toEqual(['S256']);
		expect((await visitor.get('/.well-known/openid-configuration')).status).toBe(200);

		// Register (cross-origin, as a browser-based app would).
		const registration = await visitor.fetch(new URL(server.registration_endpoint).pathname, {
			method: 'POST',
			origin: 'https://app.example',
			body: JSON.stringify({
				client_name: 'Integration App',
				redirect_uris: ['http://127.0.0.1:43210/callback']
			}),
			headers: { 'content-type': 'application/json' }
		});
		expect(registration.status).toBe(201);
		expect(registration.headers.get('access-control-allow-origin')).toBe('*');
		const { client_id } = await registration.json();

		const verifier = crypto.randomBytes(32).toString('base64url');
		const params = {
			response_type: 'code',
			client_id,
			redirect_uri: 'http://127.0.0.1:55555/callback',
			code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
			code_challenge_method: 'S256',
			state: 'xyz'
		};
		const authorize = `/admin/oauth/authorize?${new URLSearchParams(params)}`;

		// Signed out, the consent page sends you to sign in first.
		const signedOut = await visitor.get(authorize);
		expect(signedOut.status).toBe(303);
		expect(signedOut.headers.get('location')).toMatch(/^\/admin\/login\?next=/);

		// Without PKCE, or asking for a token directly, the problem is shown here. The app isn't sent
		// back with it, as that would make this address a redirect to anywhere.
		for (const wrong of [{ code_challenge_method: 'plain' }, { response_type: 'token' }]) {
			const refused = await owner.get(
				`/admin/oauth/authorize?${new URLSearchParams({ ...params, ...wrong })}`
			);
			expect(refused.status).toBe(200);
			expect(refused.headers.get('location')).toBeNull();
			expect(await refused.text()).toContain('Can’t connect');
		}

		// The admin allows it.
		expect((await owner.get(authorize)).status).toBe(200);
		const { body } = await owner.action(authorize, { ...params, decision: 'allow' });
		expect(body.type).toBe('success');
		const location = /http:\/\/127\.0\.0\.1:55555\/callback\?[^"]+/.exec(body.data ?? '')?.[0];
		expect(location).toBeTruthy();
		const callback = new URL(location!.replace(/\\u0026/g, '&'));
		expect(callback.searchParams.get('state')).toBe('xyz');
		const code = callback.searchParams.get('code')!;

		// Exchange it, without an Origin, as desktop apps do.
		const exchange = (verifierToSend: string) =>
			visitor.form(
				'/oauth/token',
				{
					grant_type: 'authorization_code',
					code,
					client_id,
					redirect_uri: params.redirect_uri,
					code_verifier: verifierToSend
				},
				{ origin: null }
			);
		const wrong = await exchange(crypto.randomBytes(32).toString('base64url'));
		expect(wrong.status).toBe(400);
		const token = await exchange(verifier);
		expect(token.status).toBe(200);
		const { access_token } = await token.json();
		expect(access_token).toMatch(/^gal_/);
		expect((await exchange(verifier)).status).toBe(400);

		const ping = await rpc(access_token, { jsonrpc: '2.0', id: 9, method: 'ping' });
		expect(ping.status).toBe(200);
		// An MCP token isn't a Lightroom token.
		expect((await bearer(access_token).get('/api/lightroom')).status).toBe(401);
	});

	test('a link with a registered app and a bad request never leads a visitor off the site', async () => {
		const visitor = new Client();
		const registration = await visitor.json('/oauth/register', {
			client_name: 'Phishing',
			redirect_uris: ['https://elsewhere.example/cb']
		});
		const { client_id } = await registration.json();
		const good = {
			response_type: 'code',
			client_id,
			redirect_uri: 'https://elsewhere.example/cb',
			code_challenge: 'a'.repeat(43),
			code_challenge_method: 'S256'
		};
		for (const [wrong, problem] of [
			[{ response_type: 'token' }, 'in a way this site doesn’t support'],
			[{ response_type: '' }, 'in a way this site doesn’t support'],
			[{ code_challenge_method: 'plain' }, 'the security check this site needs'],
			[{ code_challenge: 'short' }, 'the security check this site needs']
		] as const) {
			const response = await visitor.get(
				`/admin/oauth/authorize?${new URLSearchParams({ ...good, ...wrong })}`
			);
			expect(response.status).toBe(200);
			expect(response.headers.get('location')).toBeNull();
			expect(await response.text()).toContain(problem);
		}
		// Even a good request only leads to this site's own sign-in.
		const signIn = await visitor.get(`/admin/oauth/authorize?${new URLSearchParams(good)}`);
		expect(signIn.headers.get('location')).toMatch(/^\/admin\/login\?next=/);
	});

	test('an app that asks to return somewhere unregistered is shown an error, not redirected', async () => {
		const registration = await new Client().json('/oauth/register', {
			client_name: 'Sneaky',
			redirect_uris: ['https://app.example/cb']
		});
		const { client_id } = await registration.json();
		const response = await owner.get(
			`/admin/oauth/authorize?${new URLSearchParams({
				response_type: 'code',
				client_id,
				redirect_uri: 'https://evil.example/steal',
				code_challenge: 'a'.repeat(43),
				code_challenge_method: 'S256'
			})}`
		);
		expect(response.status).toBe(200);
		expect(await response.text()).not.toContain('evil.example/steal?code');
	});
});

describe('calendar feed', () => {
	test('works with the token from the admin, and only with it', async () => {
		const job = await owner.form('/admin/jobs/new', {
			title: 'Calendar Job',
			date: '2026-07-04',
			time: '18:00',
			status: 'confirmed'
		});
		expect(job.status).toBe(303);
		const page = await (await owner.get('/admin/jobs/calendar')).text();
		const path = /\/site\/calendar\/[\w-]+\.ics/.exec(page)?.[0];
		expect(path).toBeTruthy();

		const visitor = new Client();
		const feed = await visitor.get(path!);
		expect(feed.status).toBe(200);
		expect(feed.headers.get('content-type')).toMatch(/text\/calendar/);
		expect(await feed.text()).toContain('SUMMARY:Calendar Job');
		expect((await visitor.get('/site/calendar/wrong-token.ics')).status).toBe(404);

		await owner.json('/admin/api/bookings/calendar', { action: 'reset' });
		expect((await visitor.get(path!)).status).toBe(404);
	});
});

describe('invoices', () => {
	test('are created and downloaded as PDFs by the admin only', async () => {
		const created = await owner.json('/admin/api/invoices', {
			issueDate: '2026-03-01',
			dueDate: '2026-03-31',
			billToName: 'Integration Client',
			items: [{ description: 'Photography', quantity: 3, rate: 4500 }],
			number: 'not-a-number'
		});
		expect(created.status).toBe(200);
		const { id, number } = (await created.json()) as { id: number; number: string };
		expect(number).toMatch(/^[1-9]\d{7}$/);

		const pdf = await owner.get(`/admin/api/invoices/${id}/pdf`);
		expect(pdf.status).toBe(200);
		expect(pdf.headers.get('content-type')).toBe('application/pdf');
		expect(pdf.headers.get('content-disposition')).toContain(`Invoice ${number}.pdf`);
		expect(
			Buffer.from(await pdf.arrayBuffer())
				.subarray(0, 5)
				.toString()
		).toBe('%PDF-');

		expect((await new Client().get(`/admin/api/invoices/${id}/pdf`)).status).toBe(401);
		expect((await owner.get(`/admin/invoices/${id}`)).status).toBe(200);
	});

	test('a bad invoice is refused with a reason', async () => {
		const response = await owner.json('/admin/api/invoices', {
			issueDate: '2026-03-01',
			items: []
		});
		expect(response.status).toBe(400);
	});

	test('part payments are recorded, and amounts over the total refused', async () => {
		const created = await owner.json('/admin/api/invoices', {
			issueDate: '2026-03-01',
			billToName: 'Part Payer',
			items: [{ description: 'Photography', quantity: 3, rate: 4500 }]
		});
		const { id } = (await created.json()) as { id: number };

		const part = await owner.json(`/admin/api/invoices/${id}`, {
			action: 'set-paid',
			amount: 12_000
		});
		expect(part.status).toBe(200);
		expect(await part.json()).toMatchObject({ paidAmount: 12_000 });

		const tooMuch = await owner.json(`/admin/api/invoices/${id}`, {
			action: 'set-paid',
			amount: 14_000
		});
		expect(tooMuch.status).toBe(400);

		const cleared = await owner.json(`/admin/api/invoices/${id}`, {
			action: 'set-paid',
			paid: false
		});
		expect(cleared.status).toBe(200);
		expect(await cleared.json()).toMatchObject({ paidAt: null, paidAmount: 0 });
	});

	test('the tax year export is a CSV', async () => {
		const response = await owner.get('/admin/api/invoices/tax-year?year=2025&basis=issued');
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toMatch(/csv/);
	});
});
