/** Signing in, and that nothing in the admin answers without it. */
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, test } from 'vitest';
import { FEATURES } from '../../src/lib/features.js';
import { admin, Client } from './client.js';

const ROUTES = path.resolve('src/routes');

/** Every admin JSON endpoint and the methods it exports, with sample values for its parameters. */
function adminEndpoints() {
	const endpoints: { path: string; methods: string[] }[] = [];
	const walk = (dir: string) => {
		for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
			const full = path.join(dir, entry.name);
			if (entry.isDirectory()) walk(full);
			else if (entry.name === '+server.ts') {
				const source = fs.readFileSync(full, 'utf8');
				const methods = [
					...source.matchAll(
						/export (?:const|async function|function) (GET|POST|PUT|PATCH|DELETE)\b/g
					)
				].map((m) => m[1]);
				const route = path
					.relative(ROUTES, path.dirname(full))
					.split(path.sep)
					.filter((part) => !/^\(.*\)$/.test(part))
					.map((part) => (/^\[.*\]$/.test(part) ? '1' : part))
					.join('/');
				endpoints.push({ path: `/${route}`, methods });
			}
		}
	};
	walk(path.join(ROUTES, 'admin'));
	return endpoints.filter((e) => e.path !== '/admin/login/passkey');
}

// An endpoint of a feature that's off answers 404 before its guard is reached.
beforeAll(async () => {
	const client = await admin();
	const everything = Object.fromEntries(FEATURES.map((feature) => [feature, 'on']));
	const response = await client.form('/admin/settings/features?/save', everything);
	expect(response.status).toBeLessThan(400);
});

describe('signed out', () => {
	const visitor = new Client();

	test('admin pages send you to sign in, and come back after', async () => {
		for (const page of [
			'/admin',
			'/admin/albums',
			'/admin/jobs',
			'/admin/invoices',
			'/admin/settings',
			'/admin/analytics'
		]) {
			const response = await visitor.get(page);
			expect(response.status, page).toBe(303);
			expect(response.headers.get('location'), page).toMatch(/^\/admin\/login/);
		}
	});

	const endpoints = adminEndpoints();

	test('the endpoint list was found', () => {
		expect(endpoints.length).toBeGreaterThan(20);
	});

	test.each(endpoints.flatMap((e) => e.methods.map((method) => [method, e.path] as const)))(
		'%s %s needs a session',
		async (method, route) => {
			const response = await visitor.fetch(route, {
				method,
				body: method === 'GET' ? undefined : '{"action":"create-token"}',
				headers: method === 'GET' ? {} : { 'content-type': 'application/json' }
			});
			// 401 from requireAdmin, or the sign-in redirect for pages with their own endpoints.
			expect([401, 303], `${method} ${route} answered ${response.status}`).toContain(
				response.status
			);
		}
	);

	test('the plugin download and backup files need a session too', async () => {
		expect([401, 303]).toContain((await visitor.get('/admin/lightroom/plugin.zip')).status);
		expect([401, 303]).toContain((await visitor.get('/admin/api/backups/everything')).status);
	});
});

describe('signing in', () => {
	test('a wrong password is refused without a session', async () => {
		const client = new Client();
		const response = await client.signIn('wrong-password');
		expect(response.status).toBe(400);
		expect(client.cookies.has('gallery_session')).toBe(false);
	});

	test('the right password gives an http-only session cookie', async () => {
		const client = new Client();
		const response = await client.signIn();
		expect(response.status).toBe(303);
		expect(response.headers.get('location')).toBe('/admin');
		const cookie = response.headers.getSetCookie().find((c) => c.startsWith('gallery_session='))!;
		expect(cookie).toMatch(/HttpOnly/i);
		expect(cookie).toMatch(/SameSite=Lax/i);
		expect((await client.get('/admin')).status).toBe(200);
	});

	test('?next only returns to admin pages', async () => {
		const client = new Client();
		const form = { username: 'admin', password: 'integration-test-password' };
		const inside = await client.form('/admin/login?next=/admin/jobs', form);
		expect(inside.headers.get('location')).toBe('/admin/jobs');
		for (const next of [
			'//evil.example',
			'https://evil.example',
			'/admin.evil.example',
			'/\\evil.example'
		]) {
			const fresh = new Client();
			const response = await fresh.form(`/admin/login?next=${encodeURIComponent(next)}`, form);
			const location = response.headers.get('location')!;
			expect(new URL(location, 'http://site.test').host, next).toBe('site.test');
		}
	});

	test('signing out ends the session', async () => {
		const client = await admin();
		const response = await client.fetch('/admin/logout', { method: 'POST' });
		expect([200, 303]).toContain(response.status);
		expect((await client.get('/admin')).status).toBe(303);
	});

	test('a forged session cookie is ignored', async () => {
		const client = new Client();
		client.cookies.set(
			'gallery_session',
			Buffer.from('{"u":"admin","e":99999999999999}').toString('base64url') + '.forged'
		);
		expect((await client.get('/admin')).status).toBe(303);
	});

	test('guessing is slowed down after eight attempts', async () => {
		const client = new Client();
		const statuses: number[] = [];
		for (let i = 0; i < 9; i++) statuses.push((await client.signIn(`guess-${i}`)).status);
		expect(statuses.slice(0, 8).every((s) => s === 400)).toBe(true);
		expect(statuses[8]).toBe(429);
		// Even the right password waits.
		expect((await client.signIn()).status).toBe(429);
		// Another address is unaffected.
		expect((await new Client().signIn()).status).toBe(303);
	});
});

describe('signed in', () => {
	test('admin pages render', async () => {
		const client = await admin();
		for (const page of [
			'/admin',
			'/admin/albums',
			'/admin/albums/new',
			'/admin/jobs',
			'/admin/jobs/new',
			'/admin/jobs/calendar',
			'/admin/invoices',
			'/admin/invoices/new',
			'/admin/invoices/settings',
			'/admin/invoices/tax-year',
			'/admin/enquiries',
			'/admin/leads',
			'/admin/leads/new',
			'/admin/leads/profile',
			'/admin/analytics',
			'/admin/analytics?tab=audience',
			'/admin/settings/appearance',
			'/admin/settings/appearance/themes/paper',
			'/admin/settings',
			'/admin/settings/backups',
			'/admin/settings/storage',
			'/admin/settings/features',
			'/admin/settings/errors',
			'/admin/lightroom',
			'/admin/widgets',
			'/admin/mcp'
		]) {
			const response = await client.get(page);
			expect(response.status, page).toBe(200);
			expect(await response.text(), page).toContain('</html>');
		}
	});

	test('errors are reported and can be marked fixed', async () => {
		const client = await admin();
		const visitor = new Client();
		const browser = await visitor.json('/site/errors', {
			name: 'TypeError',
			message: 'Integration browser error',
			stack: 'TypeError: Integration browser error\n    at x (/_app/a.js:1:1)',
			path: '/somewhere'
		});
		expect(browser.status).toBe(204);
		expect((await client.json('/admin/api/errors', { action: 'test' })).status).toBe(200);
		const page = await (await client.get('/admin/settings/errors')).text();
		expect(page).toContain('Integration browser error');
		expect(page).toContain('A test error');
		expect((await client.json('/admin/api/errors', { action: 'resolve-all' })).status).toBe(200);
	});

	test('the admin search index answers', async () => {
		const client = await admin();
		const response = await client.get('/admin/api/search');
		expect(response.status).toBe(200);
	});
});
