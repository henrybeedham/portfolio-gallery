/** Tokens, OAuth, passkeys, Markdown and byte ranges: the parts that keep the site's doors shut. */
import crypto from 'node:crypto';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
	createApiToken,
	listApiTokens,
	revokeApiToken,
	verifyApiToken
} from '#lib/server/api-tokens.js';
import { sign } from '#lib/server/auth.js';
import { isContinuation, requestedRange } from '#lib/server/files.js';
import { markdownSummary, renderMarkdown } from '#lib/server/markdown.js';
import {
	exchangeCode,
	issueCode,
	matchesRedirect,
	readClient,
	registerClient
} from '#lib/server/oauth.js';
import {
	hasPasskeys,
	loginOptions,
	PasskeyError,
	registerPasskey,
	registrationOptions,
	verifyLogin
} from '#lib/server/passkeys.js';
import { contentDisposition, zipName } from '#lib/server/zip.js';
import { fakeCookies } from './helpers.js';

afterEach(() => {
	vi.useRealTimers();
});

describe('API tokens', () => {
	test('a token works only for its scope; full works for everything', async () => {
		const full = await createApiToken('Lightroom', 'full');
		const mcp = await createApiToken('Claude', 'mcp');
		const widget = await createApiToken('Phone', 'widget');
		expect(full).toMatch(/^gal_/);

		expect(await verifyApiToken(full, 'full')).not.toBeNull();
		expect(await verifyApiToken(full, 'mcp')).not.toBeNull();
		expect(await verifyApiToken(full, 'widget')).not.toBeNull();

		expect(await verifyApiToken(mcp, 'mcp')).not.toBeNull();
		expect(await verifyApiToken(mcp, 'full')).toBeNull();
		// Reading the widget summary is the least any token may do.
		expect(await verifyApiToken(mcp, 'widget')).not.toBeNull();

		expect(await verifyApiToken(widget, 'widget')).not.toBeNull();
		expect(await verifyApiToken(widget, 'full')).toBeNull();
		expect(await verifyApiToken(widget, 'mcp')).toBeNull();
	});

	test('unknown, malformed and revoked tokens fail', async () => {
		expect(await verifyApiToken('gal_nope', 'full')).toBeNull();
		expect(await verifyApiToken('not-a-token', 'full')).toBeNull();
		expect(await verifyApiToken('gal_' + 'x'.repeat(300), 'full')).toBeNull();
		const token = await createApiToken('Temporary', 'full');
		const [row] = (await listApiTokens('full')).filter((t) => t.name === 'Temporary');
		// Revoking needs the right scope.
		await revokeApiToken(row.id, 'widget');
		expect(await verifyApiToken(token, 'full')).not.toBeNull();
		await revokeApiToken(row.id, 'full');
		expect(await verifyApiToken(token, 'full')).toBeNull();
	});

	test('use is recorded', async () => {
		const token = await createApiToken('Used', 'widget');
		await verifyApiToken(token, 'widget');
		expect((await listApiTokens('widget')).find((t) => t.name === 'Used')?.lastUsedAt).toBeTruthy();
	});
});

const signed = (value: unknown) => sign(Buffer.from(JSON.stringify(value)).toString('base64url'));

describe('OAuth for MCP apps', () => {
	const verifier = crypto.randomBytes(32).toString('base64url');
	const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');

	function register(redirect = 'http://127.0.0.1:33418/callback') {
		const result = registerClient({ client_name: 'Test App', redirect_uris: [redirect] });
		if (!result.ok) throw new Error(result.error);
		const clientId = result.body.client_id as string;
		return { clientId, client: readClient(clientId)!, redirect };
	}

	test.each([
		'https://app.example.com/cb',
		'http://localhost:1234/cb',
		'http://127.0.0.1/cb',
		'cursor://anysphere.cursor-retrieval/oauth/callback'
	])('allows redirect %s', (uri) => {
		expect(registerClient({ redirect_uris: [uri] }).ok).toBe(true);
	});

	test.each([
		'http://evil.example/cb',
		'javascript:alert(1)',
		'data:text/html,hi',
		'https://app.example.com/cb#frag',
		'not a url'
	])('refuses redirect %s', (uri) => {
		expect(registerClient({ redirect_uris: [uri] }).ok).toBe(false);
	});

	test('refuses confidential clients, and missing or too many redirects', () => {
		expect(registerClient({ redirect_uris: [] }).ok).toBe(false);
		expect(registerClient({}).ok).toBe(false);
		expect(registerClient({ redirect_uris: Array(11).fill('https://a.example/cb') }).ok).toBe(
			false
		);
		expect(
			registerClient({
				redirect_uris: ['https://a.example/cb'],
				token_endpoint_auth_method: 'client_secret_post'
			}).ok
		).toBe(false);
	});

	test('client ids are signed, so they can’t be edited', () => {
		const { clientId } = register();
		expect(readClient(clientId)?.name).toBe('Test App');
		expect(readClient(clientId.slice(0, -2) + 'xx')).toBeNull();
		expect(readClient('mcp_garbage')).toBeNull();
		expect(readClient(null)).toBeNull();
	});

	test('loopback redirects may use any port, others must match exactly', () => {
		const { client } = register('http://127.0.0.1:33418/callback');
		expect(matchesRedirect(client, 'http://127.0.0.1:50000/callback')).toBe(true);
		expect(matchesRedirect(client, 'http://127.0.0.1:50000/other')).toBe(false);
		expect(matchesRedirect(client, 'http://localhost:50000/callback')).toBe(false);
		const web = register('https://app.example.com/cb').client;
		expect(matchesRedirect(web, 'https://app.example.com/cb')).toBe(true);
		expect(matchesRedirect(web, 'https://app.example.com/cb2')).toBe(false);
	});

	function params(code: string, clientId: string, redirect: string, codeVerifier = verifier) {
		return new URLSearchParams({
			grant_type: 'authorization_code',
			code,
			client_id: clientId,
			redirect_uri: redirect,
			code_verifier: codeVerifier
		});
	}

	test('a code is exchanged once for an MCP token, with PKCE', async () => {
		const { clientId, client, redirect } = register();
		const code = issueCode(clientId, client, redirect, challenge);
		const result = await exchangeCode(params(code, clientId, redirect));
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		const token = result.body.access_token as string;
		expect(await verifyApiToken(token, 'mcp')).not.toBeNull();
		expect(await verifyApiToken(token, 'full')).toBeNull();
		expect(await exchangeCode(params(code, clientId, redirect))).toMatchObject({
			ok: false,
			error: 'invalid_grant'
		});
	});

	test('a wrong verifier, client, redirect or grant is refused', async () => {
		const { clientId, client, redirect } = register();
		const other = register('https://other.example/cb');
		const code = () => issueCode(clientId, client, redirect, challenge);
		expect(await exchangeCode(params(code(), clientId, redirect, 'x'.repeat(43)))).toMatchObject({
			ok: false,
			error: 'invalid_grant'
		});
		expect(await exchangeCode(params(code(), clientId, redirect, 'short'))).toMatchObject({
			ok: false,
			error: 'invalid_request'
		});
		expect(await exchangeCode(params(code(), other.clientId, redirect))).toMatchObject({
			ok: false,
			error: 'invalid_grant'
		});
		expect(
			await exchangeCode(params(code(), clientId, 'http://127.0.0.1:1/elsewhere'))
		).toMatchObject({
			ok: false
		});
		const wrongGrant = params(code(), clientId, redirect);
		wrongGrant.set('grant_type', 'client_credentials');
		expect(await exchangeCode(wrongGrant)).toMatchObject({
			ok: false,
			error: 'unsupported_grant_type'
		});
		expect(await exchangeCode(params('forged.code', clientId, redirect))).toMatchObject({
			ok: false,
			error: 'invalid_grant'
		});
	});

	test('a signed value of another kind is not a code', async () => {
		const { clientId, client, redirect } = register();
		const { cookies, jar } = fakeCookies();
		loginOptions({ cookies, url: new URL('https://photos.example.com/admin/login') });
		const passkeyChallenge = jar.get('gallery_webauthn')!;
		const full = {
			c: clientId,
			r: redirect,
			p: challenge,
			n: client.name,
			e: Date.now() + 60_000,
			j: 'one-off'
		};
		const refused = { ok: false, error: 'invalid_grant', description: expect.any(String) };
		const wrongShape = 'The code is wrong or has expired.';
		for (const code of [
			clientId.slice(4),
			passkeyChallenge,
			signed(null),
			// Anything missing, or of another type, even with a PKCE challenge that matches.
			...Object.keys(full).map((key) => signed({ ...full, [key]: undefined })),
			...Object.keys(full).map((key) => signed({ ...full, [key]: { not: 'this' } })),
			signed({ ...full, e: String(full.e) })
		]) {
			expect(await exchangeCode(params(code, clientId, redirect))).toEqual({
				...refused,
				description: wrongShape
			});
		}
		// The same fields, whole, are a code.
		expect((await exchangeCode(params(signed(full), clientId, redirect))).ok).toBe(true);
	});

	test('a signed value of another kind is not a client id', () => {
		const { clientId, client, redirect } = register();
		const { cookies, jar } = fakeCookies();
		loginOptions({ cookies, url: new URL('https://photos.example.com/admin/login') });
		for (const value of [
			jar.get('gallery_webauthn')!,
			issueCode(clientId, client, redirect, challenge),
			signed(null),
			signed({ name: 'App' }),
			signed({ redirectUris: [redirect] }),
			signed({ name: 'App', redirectUris: [] }),
			signed({ name: 'App', redirectUris: redirect }),
			signed({ name: 'App', redirectUris: [redirect, 1] })
		]) {
			expect(readClient(`mcp_${value}`)).toBeNull();
		}
		expect(readClient(`mcp_${signed({ name: 'App', redirectUris: [redirect] })}`)).not.toBeNull();
	});

	test('a code expires after five minutes', async () => {
		const { clientId, client, redirect } = register();
		const code = issueCode(clientId, client, redirect, challenge);
		vi.useFakeTimers();
		vi.setSystemTime(Date.now() + 6 * 60 * 1000);
		expect(await exchangeCode(params(code, clientId, redirect))).toMatchObject({
			ok: false,
			error: 'invalid_grant'
		});
	});
});

describe('passkeys', () => {
	const url = new URL('https://photos.example.com/admin/settings');

	/** A software authenticator: makes an ES256 key and answers challenges like a browser would. */
	function authenticator() {
		const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
		const id = crypto.randomBytes(16).toString('base64url');
		let counter = 0;
		const authData = (count: number) => {
			const data = Buffer.alloc(37);
			crypto.createHash('sha256').update(url.hostname).digest().copy(data, 0);
			data[32] = 0x01 | 0x04;
			data.writeUInt32BE(count, 33);
			return data;
		};
		const clientData = (type: string, challenge: string, origin = url.origin) =>
			Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
		return {
			register(challenge: string) {
				return {
					id,
					clientDataJSON: clientData('webauthn.create', challenge).toString('base64url'),
					authenticatorData: authData(0).toString('base64url'),
					publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64url'),
					publicKeyAlgorithm: -7,
					transports: ['internal', '<script>']
				};
			},
			login(challenge: string, options: { origin?: string; count?: number } = {}) {
				counter = options.count ?? counter + 1;
				const data = authData(counter);
				const client = clientData('webauthn.get', challenge, options.origin);
				const signature = crypto.sign(
					'sha256',
					Buffer.concat([data, crypto.createHash('sha256').update(client).digest()]),
					privateKey
				);
				return {
					id,
					clientDataJSON: client.toString('base64url'),
					authenticatorData: data.toString('base64url'),
					signature: signature.toString('base64url')
				};
			}
		};
	}

	test('register, then sign in; challenges and counters can’t be replayed', async () => {
		const device = authenticator();
		const { cookies } = fakeCookies();
		const event = { cookies, url };

		const { challenge: regChallenge } = await registrationOptions(event);
		await registerPasskey(event, device.register(regChallenge), 'My Phone');
		expect(await hasPasskeys()).toBe(true);

		const { challenge } = loginOptions(event);
		const response = device.login(challenge);
		await expect(verifyLogin(event, response)).resolves.not.toThrow();
		// The challenge cookie is used up.
		await expect(verifyLogin(event, response)).rejects.toThrow(PasskeyError);

		// A counter that goes backwards means a cloned key.
		const again = loginOptions(event).challenge;
		await expect(verifyLogin(event, device.login(again, { count: 1 }))).rejects.toThrow(/copied/);
	});

	test('a response for another site or challenge is refused', async () => {
		const device = authenticator();
		const { cookies } = fakeCookies();
		const event = { cookies, url };
		await registerPasskey(
			event,
			device.register((await registrationOptions(event)).challenge),
			'Laptop'
		);

		loginOptions(event);
		await expect(verifyLogin(event, device.login('not-the-challenge'))).rejects.toThrow(/expired/);

		const challenge = loginOptions(event).challenge;
		await expect(
			verifyLogin(event, device.login(challenge, { origin: 'https://evil.example' }))
		).rejects.toThrow(/evil\.example/);
	});

	test('a signed value of another kind is not a challenge', async () => {
		const device = authenticator();
		const { cookies, jar } = fakeCookies();
		const event = { cookies, url };
		await registerPasskey(
			event,
			device.register((await registrationOptions(event)).challenge),
			'Tablet'
		);
		const client = registerClient({ redirect_uris: ['https://app.example.com/cb'] });
		if (!client.ok) throw new Error(client.error);
		const c = crypto.randomBytes(32).toString('base64url');
		const e = Date.now() + 60_000;
		for (const value of [
			(client.body.client_id as string).slice(4),
			signed({ c, p: 'login' }),
			signed({ c, p: 'login', e: String(e) }),
			signed({ c, p: 'register', e }),
			signed({ p: 'login', e })
		]) {
			jar.set('gallery_webauthn', value);
			await expect(verifyLogin(event, device.login(c))).rejects.toThrow(/expired/);
		}
		jar.set('gallery_webauthn', signed({ c, p: 'login', e }));
		await expect(verifyLogin(event, device.login(c))).resolves.not.toThrow();
	});

	test('a forged signature is refused', async () => {
		const device = authenticator();
		const impostor = authenticator();
		const { cookies } = fakeCookies();
		const event = { cookies, url };
		await registerPasskey(
			event,
			device.register((await registrationOptions(event)).challenge),
			'Key'
		);
		const challenge = loginOptions(event).challenge;
		const forged = { ...impostor.login(challenge), id: device.login('x').id };
		await expect(verifyLogin(event, forged)).rejects.toThrow(/signature/);
	});
});

describe('Markdown in album descriptions', () => {
	test('raw HTML is shown as text', () => {
		const html = renderMarkdown('Hello <script>alert(1)</script> <img src=x onerror=alert(1)>');
		expect(html).not.toMatch(/<script|<img/);
		expect(html).toContain('&lt;script&gt;');
	});

	test.each([
		'javascript:alert(1)',
		'JaVaScRiPt:alert(1)',
		'data:text/html,x',
		'//evil.example',
		'vbscript:x'
	])('unsafe link %s is neutralised', (href) => {
		const html = renderMarkdown(`[click](${href}) ![img](${href})`);
		expect(html).not.toContain(href);
		expect(html).toContain('href="#"');
	});

	test('safe links work, and external ones open safely', () => {
		const html = renderMarkdown('[site](https://example.com) [mail](mailto:a@b.c) [page](/about)');
		expect(html).toContain(
			'<a href="https://example.com" target="_blank" rel="noopener noreferrer"'
		);
		expect(html).toContain('href="mailto:a@b.c"');
		expect(html).toContain('href="/about"');
	});

	test('summaries are plain text, cut at a word', () => {
		expect(markdownSummary('# Title\n\n**Bold** & <b>raw</b>')).toBe('Title Bold & <b>raw</b>');
		const long = markdownSummary('word '.repeat(100), 40);
		expect(long.length).toBeLessThanOrEqual(40);
		expect(long.endsWith('…')).toBe(true);
	});
});

describe('byte ranges', () => {
	const request = (headers: Record<string, string>) => new Request('http://x/', { headers });

	test.each([
		[{}, null],
		[{ range: 'bytes=0-99' }, { start: 0, end: 99 }],
		[{ range: 'bytes=100-' }, { start: 100, end: 999 }],
		[{ range: 'bytes=-100' }, { start: 900, end: 999 }],
		[{ range: 'bytes=900-5000' }, { start: 900, end: 999 }],
		[{ range: 'bytes=1000-' }, 'unsatisfiable'],
		[{ range: 'bytes=-0' }, 'unsatisfiable'],
		[{ range: 'bytes=50-10' }, 'unsatisfiable'],
		[{ range: 'bytes=0-1,5-9' }, null],
		[{ range: 'items=0-1' }, null],
		[{ range: 'bytes=0-9', 'if-range': '"old"' }, null],
		[
			{ range: 'bytes=0-9', 'if-range': '"etag"' },
			{ start: 0, end: 9 }
		]
	])('%o → %o', (headers, expected) => {
		expect(requestedRange(request(headers), 1000, ['"etag"'])).toEqual(expected);
	});

	test('only a resumed download is a continuation', () => {
		expect(isContinuation(request({ range: 'bytes=0-' }))).toBe(false);
		expect(isContinuation(request({ range: 'bytes=500-' }))).toBe(true);
		expect(isContinuation(request({}))).toBe(false);
	});
});

describe('download names', () => {
	test('content disposition is safe for any file name', () => {
		const header = contentDisposition('Ünïcode "quoted"\r\nname.jpg');
		expect(header).not.toMatch(/[\r\n]/);
		expect(header.startsWith('attachment;')).toBe(true);
		expect(header).toContain("filename*=UTF-8''");
		expect(contentDisposition('a.jpg', 'inline').startsWith('inline;')).toBe(true);
	});

	test('ZIP names come from the album title', () => {
		expect(zipName('Summer Ball / 2026')).toMatch(/\.zip$/);
		expect(zipName('Summer Ball / 2026')).not.toContain('/');
	});
});
