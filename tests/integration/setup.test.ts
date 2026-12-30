import crypto from 'node:crypto';
/**
 * The first-run wizard, on servers of their own started without ADMIN_PASSWORD, as a new install
 * would be.
 */
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startServer, type TestServer } from '../server.js';
import { Client } from './client.js';

const ACCOUNT = { username: 'owner', password: 'a-long-setup-password' };

let fresh: TestServer;
let second: TestServer;

beforeAll(async () => {
	[fresh, second] = await Promise.all([
		startServer({ ADMIN_PASSWORD: '', ADMIN_USERNAME: '' }),
		startServer({ ADMIN_PASSWORD: '', ADMIN_USERNAME: '' })
	]);
});

afterAll(async () => {
	await Promise.all([fresh?.stop(), second?.stop()]);
});

/** The setup code the server printed to its log. */
function codeFrom(server: TestServer) {
	const code = /^\s{4}([2-9A-Z]{4}-[2-9A-Z]{4}-[2-9A-Z]{4})$/m.exec(server.output())?.[1];
	if (!code) throw new Error(`No setup code in the log:\n${server.output()}`);
	return code;
}

async function unlock(client: Client, server: TestServer) {
	const response = await client.form('/setup?/code', { code: codeFrom(server) });
	expect(response.status).toBe(303);
	expect(client.cookies.has('gallery_setup')).toBe(true);
}

describe('a new site', () => {
	test('leads every page to the wizard, and APIs say it isn’t set up', async () => {
		const visitor = new Client(fresh.url);
		const page = await visitor.get('/');
		expect(page.status).toBe(303);
		expect(page.headers.get('location')).toBe('/setup');
		expect((await visitor.get('/admin/login')).headers.get('location')).toBe('/setup');
		const api = await visitor.fetch('/api/widget');
		expect(api.status).toBe(503);
		expect((await visitor.get('/setup')).status).toBe(200);
		expect((await visitor.get('/healthz')).status).toBe(200);
	});

	test('can’t be claimed without the code from the log', async () => {
		const stranger = new Client(fresh.url);
		const wrong = await stranger.form('/setup?/code', { code: 'AAAA-BBBB-CCCC' });
		expect(wrong.status).toBe(400);
		expect(stranger.cookies.has('gallery_setup')).toBe(false);
		// Neither the account nor a restore works without it.
		const account = await stranger.form('/setup?/account', {
			username: 'intruder',
			password: 'intruder-password',
			confirm: 'intruder-password'
		});
		expect(account.status).toBe(303);
		expect(account.headers.get('location')).toBe('/setup');
		const restore = await stranger.fetch('/setup/restore', {
			method: 'POST',
			body: 'x',
			headers: { 'content-type': 'application/octet-stream' }
		});
		expect(restore.status).toBe(403);
		expect((await stranger.get('/')).headers.get('location')).toBe('/setup');
	});

	test('is set up through the wizard, signing straight in', async () => {
		const owner = new Client(fresh.url);
		await unlock(owner, fresh);

		const mismatch = await owner.form('/setup?/account', {
			...ACCOUNT,
			confirm: 'something-else-entirely'
		});
		expect(mismatch.status).toBe(400);

		const account = await owner.form('/setup?/account', { ...ACCOUNT, confirm: ACCOUNT.password });
		expect(account.status).toBe(303);
		expect(account.headers.get('location')).toBe('/setup?step=storage');
		expect(owner.cookies.has('gallery_session')).toBe(true);
		// This server's disk, as a server would choose.
		const storage = await owner.form('/setup?/storage', { kind: 'local' });
		expect(storage.headers.get('location')).toBe('/setup?step=passkey');

		// The site is open now, and the code is spent.
		expect((await new Client(fresh.url).get('/')).status).toBe(200);
		expect((await owner.get('/setup?step=passkey')).status).toBe(200);

		// Galleries only: every other feature off, and gone from the site.
		const features = await owner.form('/setup?/features', {});
		expect(features.headers.get('location')).toBe('/setup?step=site');
		expect((await owner.get('/admin/jobs')).status).toBe(404);
		expect((await owner.get('/admin/invoices/new')).status).toBe(404);
		expect((await owner.get('/admin/leads')).status).toBe(404);
		expect((await owner.json('/admin/api/leads', { id: 1, action: 'delete' })).status).toBe(404);
		expect((await owner.json('/admin/api/enquiries', { id: 1, action: 'set-read' })).status).toBe(
			404
		);
		expect((await owner.json('/mcp', { jsonrpc: '2.0', id: 1, method: 'ping' })).status).toBe(404);
		expect((await owner.get('/.well-known/oauth-authorization-server')).status).toBe(404);
		expect((await owner.get('/api/widget')).status).toBe(404);
		expect((await owner.get('/admin/albums')).status).toBe(200);
		const everything = Object.fromEntries(
			['jobs', 'invoices', 'enquiries', 'leads', 'analytics', 'lightroom', 'widgets', 'mcp'].map(
				(id) => [id, 'on']
			)
		);
		expect((await owner.form('/setup?/features', everything)).status).toBe(303);
		expect((await owner.get('/admin/jobs')).status).toBe(200);
		for (const page of ['/admin/leads', '/admin/leads/new', '/admin/leads/profile']) {
			expect((await owner.get(page)).status, page).toBe(200);
		}

		expect(
			(await owner.form('/setup?/site', { siteTitle: 'Wizard Studio', ownerName: 'Sam' })).status
		).toBe(303);
		expect((await owner.form('/setup?/look', { theme: 'paper', scheme: 'dark' })).status).toBe(303);
		const finish = await owner.form('/setup?/finish', {});
		expect(finish.headers.get('location')).toBe('/admin');

		expect(await (await new Client(fresh.url).get('/')).text()).toContain('Wizard Studio');
		// The wizard is closed.
		expect((await owner.get('/setup')).headers.get('location')).toBe('/admin');

		// And the account signs in like any other.
		const again = new Client(fresh.url);
		const signIn = await again.form('/admin/login', ACCOUNT);
		expect(signIn.status).toBe(303);
		expect(again.cookies.has('gallery_session')).toBe(true);
	});

	test('can be restored from another site’s backup instead', async () => {
		// A backup from the site just set up.
		const owner = new Client(fresh.url);
		await owner.form('/admin/login', ACCOUNT);
		const { name } = await (await owner.json('/admin/api/backups', { action: 'create' })).json();
		const backup = Buffer.from(await (await owner.get(`/admin/api/backups/${name}`)).arrayBuffer());
		expect(backup.length).toBeGreaterThan(100);

		const mover = new Client(second.url);
		await unlock(mover, second);
		// In pieces, as the wizard sends it (one is enough for a small backup).
		const restored = await mover.fetch('/setup/restore', {
			method: 'POST',
			body: new Uint8Array(backup),
			headers: {
				'content-type': 'application/octet-stream',
				'x-upload-id': crypto.randomBytes(16).toString('hex'),
				'x-upload-offset': '0',
				'x-upload-size': String(backup.length),
				'x-filename': 'backup.json.gz'
			}
		});
		expect(restored.status, await restored.clone().text()).toBe(200);
		// The backup had an account, so setup is over: sign in with it.
		expect(await restored.json()).toEqual({ next: '/admin/login' });
		expect(await (await new Client(second.url).get('/')).text()).toContain('Wizard Studio');
		const signIn = await new Client(second.url).form('/admin/login', ACCOUNT);
		expect(signIn.status).toBe(303);
	});
});
