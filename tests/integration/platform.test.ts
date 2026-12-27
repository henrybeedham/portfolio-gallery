/** What every response gets from server.js and hooks.server.ts, whoever asks. */
import crypto from 'node:crypto';
import http from 'node:http';
import zlib from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { Client } from './client.js';

const visitor = new Client();

describe('the server', () => {
	test('answers its health check', async () => {
		const response = await visitor.get('/healthz');
		expect(response.status).toBe(200);
		expect(await response.text()).toBe('ok');
	});

	test('serves the homepage with security headers and a hash-based CSP', async () => {
		const response = await visitor.get('/');
		expect(response.status).toBe(200);
		expect(response.headers.get('x-frame-options')).toBe('SAMEORIGIN');
		expect(response.headers.get('x-content-type-options')).toBe('nosniff');
		expect(response.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
		expect(response.headers.get('permissions-policy')).toBe(
			'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()'
		);
		// The copy kept in memory (page-cache.ts) has it too.
		const kept = await visitor.get('/');
		expect(kept.headers.get('permissions-policy')).toContain('camera=()');
		// Not over plain http.
		expect(response.headers.get('strict-transport-security')).toBeNull();

		const csp = response.headers.get('content-security-policy') ?? '';
		expect(csp).toContain("object-src 'none'");
		expect(csp).toContain("frame-ancestors 'self'");
		expect(csp).toContain("form-action 'self'");
		// Hashes rather than a nonce, so a page kept by a CDN doesn't reuse one (cdn.ts).
		expect(csp).not.toContain("'nonce-");
		const scriptSrc = /script-src ([^;]+)/.exec(csp)?.[1] ?? '';
		const html = await response.text();
		const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)];
		expect(inline.length).toBeGreaterThan(0);
		// Every inline script that runs is allowed by its hash.
		for (const [tag, body] of inline) {
			if (/type="application\/json"/.test(tag)) continue;
			const hash = crypto.createHash('sha256').update(body).digest('base64');
			expect(scriptSrc).toContain(`'sha256-${hash}'`);
		}
	});

	test('sends HSTS when the proxy says the request was https', async () => {
		const response = await visitor.get('/healthz', { 'x-forwarded-proto': 'https' });
		expect(response.headers.get('strict-transport-security')).toMatch(/max-age=\d+/);
	});

	test('gzips pages and JSON for clients that accept it', async () => {
		const raw = await new Promise<{ headers: http.IncomingHttpHeaders; body: Buffer }>(
			(resolve, reject) => {
				http
					.get(visitor.url('/'), { headers: { 'accept-encoding': 'gzip' } }, (res) => {
						const chunks: Buffer[] = [];
						res.on('data', (chunk) => chunks.push(chunk));
						res.on('end', () => resolve({ headers: res.headers, body: Buffer.concat(chunks) }));
					})
					.on('error', reject);
			}
		);
		expect(raw.headers['content-encoding']).toBe('gzip');
		expect(raw.headers.vary).toMatch(/Accept-Encoding/i);
		expect(zlib.gunzipSync(raw.body).toString()).toContain('<!doctype html>');
	});

	test('unknown pages are 404s', async () => {
		expect((await visitor.get('/no-such-album')).status).toBe(404);
		expect((await visitor.get('/media/nope/thumb')).status).toBe(404);
		expect((await visitor.get('/site/fonts/nope/nope.woff2')).status).toBe(404);
	});
});

describe('request bodies', () => {
	test('ordinary requests are capped at 1 MB', async () => {
		const response = await visitor.fetch('/admin/api/search', {
			method: 'POST',
			body: 'x'.repeat(1024 * 1024 + 1),
			headers: { 'content-type': 'application/json' }
		});
		expect(response.status).toBe(413);
	});

	test('upload endpoints accept large bodies (and then ask for a session)', async () => {
		const response = await visitor.fetch('/admin/api/albums/1/upload', {
			method: 'POST',
			body: new Uint8Array(2 * 1024 * 1024),
			headers: { 'content-type': 'application/octet-stream' }
		});
		expect(response.status).toBe(401);
	});
});

describe('cross-site requests', () => {
	test('a post from another site is blocked', async () => {
		const response = await visitor.form(
			'/admin/login',
			{ username: 'a', password: 'b' },
			{
				origin: 'https://evil.example'
			}
		);
		expect(response.status).toBe(403);
	});

	test('a form post without an Origin is blocked', async () => {
		const response = await visitor.form(
			'/admin/login',
			{ username: 'a', password: 'b' },
			{ origin: null }
		);
		expect(response.status).toBe(403);
	});

	test('JSON from another site is blocked too', async () => {
		const response = await visitor.fetch('/admin/api/search', {
			method: 'POST',
			body: '{}',
			origin: 'https://evil.example',
			headers: { 'content-type': 'application/json' }
		});
		expect(response.status).toBe(403);
	});

	test('the OAuth token endpoint takes Origin-less and cross-site form posts', async () => {
		for (const origin of [null, 'https://app.example']) {
			const response = await visitor.form(
				'/oauth/token',
				{ grant_type: 'authorization_code' },
				{ origin }
			);
			expect(response.status).toBe(400);
			expect(await response.json()).toMatchObject({ error: 'invalid_grant' });
		}
	});
});

describe('search engines', () => {
	test('robots.txt keeps the admin out and points at the sitemap', async () => {
		const response = await visitor.get('/robots.txt');
		const text = await response.text();
		expect(text).toContain('Disallow: /admin');
		expect(text).toContain('Disallow: /api/');
		expect(text).toMatch(/Sitemap: http:\/\/127\.0\.0\.1:\d+\/sitemap\.xml/);
	});

	test('the sitemap is XML', async () => {
		const response = await visitor.get('/sitemap.xml');
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toMatch(/xml/);
		expect(await response.text()).toContain('<urlset');
	});

	test('the web app manifest and icons are served', async () => {
		const manifest = await visitor.get('/site/manifest.webmanifest');
		expect(manifest.status).toBe(200);
		const html = await (await visitor.get('/')).text();
		const favicon = /<link[^>]+rel="icon"[^>]+href="([^"]+)"/.exec(html)?.[1];
		expect(favicon).toBeTruthy();
		const icon = await visitor.get(favicon!.replace(/&amp;/g, '&'));
		expect(icon.status).toBe(200);
		expect(icon.headers.get('content-type')).toMatch(/svg/);
	});
});
