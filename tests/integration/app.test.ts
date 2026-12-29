/** The iPhone app's API: signing in, what its token can and can't do, and every address in it. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import { beforeAll, describe, expect, test } from 'vitest';
import { makePhoto } from '../fixtures/images.js';
import { TEST_ADMIN } from '../server.js';
import { admin, Client, uploadFile } from './client.js';

const API = '/api/app/v1';
const REDIRECT = 'portfolio-gallery://oauth';

let owner: Client;

/** Signs in as the app does: PKCE, the consent page, then the code for a token. */
async function signInApp(device = 'iPhone 18 Pro') {
	const verifier = crypto.randomBytes(32).toString('base64url');
	const params = {
		response_type: 'code',
		client_id: 'gallery-ios',
		redirect_uri: REDIRECT,
		code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
		code_challenge_method: 'S256',
		state: 'abc',
		device
	};
	const page = await owner.get(`/admin/oauth/authorize?${new URLSearchParams(params)}`);
	expect(await page.text()).toContain('full access');
	const { body } = await owner.action('/admin/oauth/authorize', { ...params, decision: 'allow' });
	const location = /portfolio-gallery:\/\/oauth\?[^"]+/.exec(body.data ?? '')?.[0];
	const callback = new URL(location!.replace(/\\u0026/g, '&'));
	const response = await new Client().form(
		'/oauth/token',
		{
			grant_type: 'authorization_code',
			code: callback.searchParams.get('code')!,
			client_id: params.client_id,
			redirect_uri: REDIRECT,
			code_verifier: verifier
		},
		{ origin: null }
	);
	expect(response.status).toBe(200);
	return ((await response.json()) as { access_token: string }).access_token;
}

/** The app: a bearer token, no cookies and no Origin. */
class App {
	client = new Client();
	constructor(readonly token: string) {}
	send(method: string, path: string, body?: unknown) {
		return this.client.fetch(`${API}/${path}`, {
			method,
			origin: null,
			body: body === undefined ? undefined : JSON.stringify(body),
			headers: {
				accept: 'application/json',
				authorization: `Bearer ${this.token}`,
				...(body === undefined ? {} : { 'content-type': 'application/json' })
			}
		});
	}
	async json(method: string, path: string, body?: unknown) {
		const response = await this.send(method, path, body);
		const text = await response.text();
		expect(response.status, `${method} ${path}: ${text.slice(0, 300)}`).toBe(200);
		return JSON.parse(text);
	}
}

let app: App;

beforeAll(async () => {
	owner = await admin();
	app = new App(await signInApp());
});

/** Every route in the table, read from its source since it can't be imported here. */
const routes = [
	...fs
		.readFileSync('src/routes/api/app/v1/routes.ts', 'utf8')
		.matchAll(/^\t(GET|POST|PUT|DELETE)\('([^']+)'/gm)
].map((match) => [match[1], match[2]] as const);

describe('who may use it', () => {
	test('the site says what it is without signing in', async () => {
		const response = await new Client().get(API);
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({ app: 'portfolio-gallery', api: 1 });
	});

	test('the routes were found', () => expect(routes.length).toBeGreaterThan(60));

	test.each(routes)('%s %s needs the app’s token', async (method, path) => {
		const address = `${API}/${path.replace(/:\w+/g, '1')}`;
		const init = {
			method,
			body: method === 'GET' ? undefined : '{"action":"x"}',
			headers: { 'content-type': 'application/json' } as Record<string, string>
		};
		expect((await new Client().fetch(address, init)).status).toBe(401);
		// The owner's own session, which a page on another site could borrow, doesn't count.
		expect((await owner.fetch(address, init)).status).toBe(401);
	});

	test('no other kind of token works', async () => {
		for (const path of ['/admin/api/lightroom', '/admin/api/mcp', '/admin/api/widgets']) {
			const made = await owner.json(path, { action: 'create-token', name: 'Other' });
			const { token } = (await made.json()) as { token: string };
			expect((await new App(token).send('GET', 'session')).status, path).toBe(401);
		}
	});

	test('the app’s token isn’t good anywhere else', async () => {
		const headers = { authorization: `Bearer ${app.token}`, accept: 'text/html' };
		const visitor = new Client();
		expect((await visitor.fetch('/admin', { headers })).status).toBe(303);
		expect((await visitor.fetch('/admin/api/search', { headers })).status).toBe(401);
		expect((await visitor.fetch('/api/lightroom', { headers })).status).toBe(401);
		const mcp = await visitor.fetch('/mcp', {
			method: 'POST',
			body: '{}',
			headers: { ...headers, 'content-type': 'application/json' }
		});
		expect(mcp.status).toBe(401);
	});

	test('another site can’t send to it from a browser', async () => {
		const response = await app.client.fetch(`${API}/settings`, {
			method: 'POST',
			origin: 'https://elsewhere.example',
			body: '{}',
			headers: { authorization: `Bearer ${app.token}`, 'content-type': 'application/json' }
		});
		expect(response.status).toBe(403);
	});

	test('its code only goes back to the app', async () => {
		const params = new URLSearchParams({
			response_type: 'code',
			client_id: 'gallery-ios',
			redirect_uri: 'https://elsewhere.example/cb',
			code_challenge: 'a'.repeat(43),
			code_challenge_method: 'S256'
		});
		const page = await owner.get(`/admin/oauth/authorize?${params}`);
		expect(await page.text()).toContain('Can’t connect');
	});
});

describe('using the site', () => {
	test('every page answers', async () => {
		// Updates is only there when the site can update itself, which this one can't.
		for (const [method, path] of routes) {
			if (method !== 'GET' || path.includes(':') || /everything|plugin|updates/.test(path))
				continue;
			expect((await app.send('GET', path)).status, path).toBe(200);
		}
		expect((await app.send('GET', 'nothing/here')).status).toBe(404);
	});

	test('the session says how the site looks', async () => {
		const session = await app.json('GET', 'session');
		expect(session).toMatchObject({ username: TEST_ADMIN.username, features: { app: true } });
		const { appearance } = session;
		const theme = appearance.themes.find((t: { id: string }) => t.id === appearance.admin.theme);
		expect(theme.light.bg).toMatch(/^#/);
		const font = await app.send('GET', 'fonts/lora/file?weight=400');
		expect(
			Buffer.from(await font.arrayBuffer())
				.subarray(0, 4)
				.toString()
		).toBe('wOFF');
		expect((await app.send('GET', 'fonts/system/file')).status).toBe(404);
	});

	test('the homepage comes with its words, and none of the site’s secrets', async () => {
		const { settings } = await app.json('GET', 'home');
		expect(settings).toMatchObject({ siteTitle: expect.any(String), features: { app: true } });
		expect(settings).not.toHaveProperty('discordWebhook');
	});

	test('a gallery, from making it to deleting it', async () => {
		const wrong = await app.send('POST', 'albums', { title: 'App', slug: 'admin' });
		expect(wrong.status).toBe(400);
		expect(await wrong.json()).toMatchObject({ field: 'slug', message: expect.any(String) });

		const { id } = await app.json('POST', 'albums', {
			title: 'From The App',
			slug: 'from-the-app',
			is_public: false,
			show_on_home: true
		});
		const sent = await uploadFile(app.client, id, 'app.jpg', await makePhoto(), {
			path: `${API}/albums/${id}/upload`,
			headers: { authorization: `Bearer ${app.token}` }
		});
		expect(sent.status).toBe(200);

		const album = await app.json('GET', `albums/${id}`);
		expect(album.photos).toHaveLength(1);
		expect(album.album).toMatchObject({ isPublic: false });

		// A private album's photo: for the app, not for visitors.
		const photo = `/media/${album.photos[0].key}/thumb`;
		expect((await new Client().get(photo)).status).toBe(404);
		const mine = await app.client.get(photo, { authorization: `Bearer ${app.token}` });
		expect(mine.status).toBe(200);

		await app.json('PUT', `albums/${id}`, {
			title: 'Renamed In The App',
			slug: 'from-the-app',
			is_public: true,
			password_enabled: true,
			password: 'open sesame'
		});
		// As the owner, then as a visitor who has to unlock it.
		expect((await app.json('GET', 'galleries/from-the-app')).status).toBe('ok');
		expect((await app.json('GET', 'galleries/from-the-app?preview')).status).toBe('locked');
		const refused = await app.send('POST', 'galleries/from-the-app', { password: 'nope' });
		expect(refused.status).toBe(400);
		await app.json('POST', 'galleries/from-the-app', { password: 'open sesame' });
		expect((await app.json('GET', 'galleries/from-the-app?preview')).status).toBe('ok');
		const zip = await app.send('GET', 'galleries/from-the-app/download');
		expect(zip.headers.get('content-type')).toBe('application/zip');
		await zip.arrayBuffer();

		await app.json('DELETE', `albums/${id}`);
		expect((await app.send('GET', `albums/${id}`)).status).toBe(404);
	});

	test('a job with an invoice, and its PDF', async () => {
		const { id } = await app.json('POST', 'jobs', {
			title: 'App Shoot',
			client: 'App Client',
			date: '2030-05-01',
			time: '14:00',
			end_time: '16:00',
			status: 'confirmed'
		});
		const { booking } = await app.json('GET', `jobs/${id}`);
		expect(booking).toMatchObject({ startsAt: '2030-05-01T14:00', endsAt: '2030-05-01T16:00' });

		const { initial } = await app.json('GET', `invoices/new?job=${id}`);
		const { path } = await app.json('POST', 'invoices/preview', initial);
		expect(path).toMatch(/^invoices\/preview\//);
		const preview = await app.send('GET', path);
		expect(preview.headers.get('content-type')).toBe('application/pdf');

		const saved = await app.json('POST', 'invoices', { ...initial, billToName: 'App Client' });
		const pdf = await app.send('GET', `invoices/${saved.id}/pdf`);
		expect(
			Buffer.from(await pdf.arrayBuffer())
				.subarray(0, 4)
				.toString()
		).toBe('%PDF');
		await app.json('DELETE', `invoices/${saved.id}`);
		await app.json('DELETE', `jobs/${id}`);
	});

	test('settings with a file, as a form', async () => {
		const { current } = await app.json('GET', 'settings');
		const form = new FormData();
		form.set('action', 'save');
		for (const [name, value] of Object.entries(current)) {
			if (typeof value === 'string' || typeof value === 'number') form.set(name, String(value));
			else if (value === true) form.set(name, 'on');
		}
		for (const [kind, on] of Object.entries(current.notifications)) {
			if (on) form.set(`notify-${kind}`, 'on');
		}
		form.set('heroImage', new Blob([new Uint8Array(await makePhoto())]), 'hero.jpg');
		const response = await app.client.fetch(`${API}/settings`, {
			method: 'POST',
			origin: null,
			body: form,
			headers: { authorization: `Bearer ${app.token}` }
		});
		expect(response.status).toBe(200);
		const after = (await app.json('GET', 'settings')).current;
		expect(after.heroImage).toBeTruthy();
		expect(after).toEqual({ ...current, heroImage: after.heroImage });
		await app.json('POST', 'settings', { action: 'removeHero' });
		expect((await app.send('POST', 'settings', { action: 'constructor' })).status).toBe(400);
	});

	test('a feature that’s off is gone from it', async () => {
		const { features } = await app.json('GET', 'features');
		await app.json('POST', 'features', { ...features, jobs: false, mcp: false });
		expect((await app.send('GET', 'jobs')).status).toBe(404);
		expect((await app.send('GET', 'albums')).status).toBe(200);
		// The app can still be signed in to with MCP off.
		expect(await signInApp('iPad')).toMatch(/^gal_/);
		await app.json('POST', 'features', { ...features });
		expect((await app.send('GET', 'jobs')).status).toBe(200);
	});
});

describe('signing out', () => {
	test('devices are listed, and can be signed out', async () => {
		const other = new App(await signInApp('Old iPhone'));
		const { devices } = await app.json('GET', 'devices');
		expect(devices.filter((d: { current: boolean }) => d.current)).toHaveLength(1);
		const old = devices.find((d: { name: string }) => d.name === 'Old iPhone');
		await owner.json('/admin/api/app', { action: 'revoke', id: old.id });
		expect((await other.send('GET', 'session')).status).toBe(401);

		const third = new App(await signInApp('Third'));
		await third.json('DELETE', 'session');
		expect((await third.send('GET', 'session')).status).toBe(401);
	});

	test('changing the password signs out the other devices', async () => {
		const other = new App(await signInApp('Other'));
		const changed = await app.send('POST', 'account', {
			action: 'change',
			current: TEST_ADMIN.password,
			username: TEST_ADMIN.username,
			password: TEST_ADMIN.password
		});
		expect(changed.status).toBe(200);
		// The app has its token; a browser session would outlive being signed out.
		expect(changed.headers.getSetCookie()).toEqual([]);
		expect((await other.send('GET', 'session')).status).toBe(401);
		expect((await app.send('GET', 'session')).status).toBe(200);
	});
});
