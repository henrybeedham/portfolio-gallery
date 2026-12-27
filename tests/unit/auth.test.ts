import { afterEach, describe, expect, test, vi } from 'vitest';
import { albumAccess } from '#lib/server/access.js';
import {
	checkAdminCredentials,
	createAdminSession,
	destroyAdminSession,
	hashPassword,
	isAdminSession,
	isAlbumUnlocked,
	safeEqual,
	sign,
	unlockAlbum,
	unsign,
	verifyPassword
} from '#lib/server/auth.js';
import { addressKey, clientIp, rateLimit } from '#lib/server/ratelimit.js';
import { TEST_ADMIN } from './setup.js';
import { fakeCookies, httpsUrl, makeAlbum } from './helpers.js';

afterEach(() => {
	vi.useRealTimers();
});

describe('signing', () => {
	test('round-trips and rejects tampering', () => {
		const signed = sign('hello.world');
		expect(unsign(signed)).toBe('hello.world');
		expect(unsign(signed.slice(0, -1) + (signed.endsWith('A') ? 'B' : 'A'))).toBeNull();
		expect(unsign('hello.earth.' + signed.split('.').pop())).toBeNull();
		expect(unsign('no-dot')).toBeNull();
		expect(unsign(undefined)).toBeNull();
	});

	test('safeEqual compares any lengths', () => {
		expect(safeEqual('abc', 'abc')).toBe(true);
		expect(safeEqual('abc', 'abcd')).toBe(false);
		expect(safeEqual('', '')).toBe(true);
	});
});

describe('admin sign-in', () => {
	test('checks both username and password', async () => {
		expect(await checkAdminCredentials(TEST_ADMIN.username, TEST_ADMIN.password)).toBe(true);
		expect(await checkAdminCredentials(TEST_ADMIN.username, 'wrong')).toBe(false);
		expect(await checkAdminCredentials('someone', TEST_ADMIN.password)).toBe(false);
		expect(await checkAdminCredentials('', '')).toBe(false);
	});

	test('a session cookie signs in until it’s removed', () => {
		const { cookies, jar } = fakeCookies();
		expect(isAdminSession(cookies)).toBe(false);
		createAdminSession({ cookies, url: httpsUrl });
		// The session, and the readable hint public pages use when they come from a CDN.
		expect([...jar.keys()].sort()).toEqual(['gallery_admin', 'gallery_session']);
		expect(jar.get('gallery_admin')).toBe('1');
		expect(isAdminSession(cookies)).toBe(true);
		destroyAdminSession({ cookies, url: httpsUrl });
		expect(isAdminSession(cookies)).toBe(false);
		expect(jar.has('gallery_admin')).toBe(false);
	});

	test('a forged or edited session is refused', () => {
		const { cookies, jar } = fakeCookies();
		createAdminSession({ cookies, url: httpsUrl });
		const [name, value] = [...jar][0];
		const payload = JSON.parse(Buffer.from(value.split('.')[0], 'base64url').toString());
		const forged = Buffer.from(JSON.stringify({ ...payload, e: Date.now() + 1e12 })).toString(
			'base64url'
		);
		jar.set(name, `${forged}.${value.split('.')[1]}`);
		expect(isAdminSession(cookies)).toBe(false);
		jar.set(name, 'garbage');
		expect(isAdminSession(cookies)).toBe(false);
	});

	test('a signed value of another shape is not a session', () => {
		const { cookies, jar } = fakeCookies();
		createAdminSession({ cookies, url: httpsUrl });
		const signed = (value: unknown) =>
			sign(Buffer.from(JSON.stringify(value)).toString('base64url'));
		const real = JSON.parse(
			Buffer.from(jar.get('gallery_session')!.split('.')[0], 'base64url').toString()
		);
		jar.set('gallery_session', signed(real));
		expect(isAdminSession(cookies)).toBe(true);
		for (const wrong of [
			null,
			'text',
			[],
			{ ...real, u: undefined },
			{ ...real, c: undefined },
			{ ...real, e: undefined },
			{ ...real, e: String(real.e) }
		]) {
			jar.set('gallery_session', signed(wrong));
			expect(isAdminSession(cookies), JSON.stringify(wrong)).toBe(false);
		}
	});

	test('a session expires after 30 days', () => {
		const { cookies } = fakeCookies();
		createAdminSession({ cookies, url: httpsUrl });
		vi.useFakeTimers();
		vi.setSystemTime(Date.now() + 31 * 864e5);
		expect(isAdminSession(cookies)).toBe(false);
	});
});

describe('album passwords', () => {
	test('scrypt hashes verify and are salted', async () => {
		const hash = hashPassword('correct horse');
		expect(hash).toMatch(/^scrypt\$/);
		expect(hashPassword('correct horse')).not.toBe(hash);
		expect(await verifyPassword('correct horse', hash)).toBe(true);
		expect(await verifyPassword('wrong horse', hash)).toBe(false);
		expect(await verifyPassword('x', null)).toBe(false);
		expect(await verifyPassword('x', 'md5$abc$def')).toBe(false);
	});

	test('unlocking lasts until the password changes', async () => {
		const album = await makeAlbum({ passwordHash: hashPassword('secret1') });
		const { cookies } = fakeCookies();
		expect(isAlbumUnlocked(cookies, album)).toBe(false);
		unlockAlbum({ cookies, url: httpsUrl }, album);
		expect(isAlbumUnlocked(cookies, album)).toBe(true);
		expect(isAlbumUnlocked(cookies, { ...album, passwordHash: hashPassword('secret2') })).toBe(
			false
		);
	});

	test('an unlock for one album doesn’t open another', async () => {
		const hash = hashPassword('shared-pass');
		const a = await makeAlbum({ passwordHash: hash });
		const b = await makeAlbum({ passwordHash: hash });
		const { cookies } = fakeCookies();
		unlockAlbum({ cookies, url: httpsUrl }, a);
		expect(isAlbumUnlocked(cookies, b)).toBe(false);
	});
});

describe('albumAccess', () => {
	const past = new Date(Date.now() - 864e5).toISOString();
	const future = new Date(Date.now() + 864e5).toISOString();
	const visitor = () => ({ cookies: fakeCookies().cookies, isAdmin: false });

	test('public albums are open', async () => {
		expect(albumAccess(await makeAlbum(), visitor())).toBe('ok');
		expect(albumAccess(await makeAlbum({ expiresAt: future }), visitor())).toBe('ok');
	});

	test('private albums are hidden from visitors', async () => {
		expect(albumAccess(await makeAlbum({ isPublic: false }), visitor())).toBe('not_found');
	});

	test('expired albums say so', async () => {
		expect(albumAccess(await makeAlbum({ expiresAt: past }), visitor())).toBe('expired');
	});

	test('password albums are locked until unlocked', async () => {
		const album = await makeAlbum({ passwordHash: hashPassword('let-me-in') });
		const { cookies } = fakeCookies();
		expect(albumAccess(album, { cookies, isAdmin: false })).toBe('locked');
		unlockAlbum({ cookies, url: httpsUrl }, album);
		expect(albumAccess(album, { cookies, isAdmin: false })).toBe('ok');
	});

	test('admins see everything, unless previewing as a visitor', async () => {
		const admin = { cookies: fakeCookies().cookies, isAdmin: true };
		const locked = await makeAlbum({
			isPublic: false,
			passwordHash: hashPassword('xxxxxx'),
			expiresAt: past
		});
		expect(albumAccess(locked, admin)).toBe('ok');
		expect(albumAccess(await makeAlbum({ expiresAt: past }), { ...admin, preview: true })).toBe(
			'expired'
		);
		expect(
			albumAccess(await makeAlbum({ passwordHash: hashPassword('xxxxxx') }), {
				...admin,
				preview: true
			})
		).toBe('locked');
		// A private album can still be previewed by its admin.
		expect(albumAccess(await makeAlbum({ isPublic: false }), { ...admin, preview: true })).toBe(
			'ok'
		);
	});
});

describe('visitor addresses', () => {
	test.each([
		['192.0.2.1', '192.0.2.1'],
		['::ffff:192.0.2.1', '192.0.2.1'],
		['::FFFF:c000:0201', '192.0.2.1'],
		['0:0:0:0:0:ffff:192.0.2.1', '192.0.2.1'],
		['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
		['2001:0DB8:0001:0002:ffff:ffff:ffff:ffff', '2001:db8:1:2::/64'],
		['2001:db8:1:2::', '2001:db8:1:2::/64'],
		['2001:db8::1', '2001:db8:0:0::/64'],
		['2001:db8:0:1::1', '2001:db8:0:1::/64'],
		['::1', '0:0:0:0::/64'],
		['::', '0:0:0:0::/64'],
		['fe80::1%eth0', 'fe80:0:0:0::/64'],
		['64:ff9b::192.0.2.1', '64:ff9b:0:0::/64'],
		['unknown', 'unknown'],
		['', '']
	])('%s is counted as %s', (address, expected) => {
		expect(addressKey(address)).toBe(expected);
	});

	test('one IPv6 network shares a limit, and its neighbour has its own', async () => {
		const from = (address: string) => `net:${clientIp({ getClientAddress: () => address })}`;
		expect(await rateLimit(from('2001:db8:9:1::1'), 1, 1000)).toBe(true);
		expect(await rateLimit(from('2001:db8:9:1:aaaa::2'), 1, 1000)).toBe(false);
		expect(await rateLimit(from('2001:db8:9:2::1'), 1, 1000)).toBe(true);
	});

	test('an address that can’t be read is unknown', () => {
		const getClientAddress = () => {
			throw new Error('No address');
		};
		expect(clientIp({ getClientAddress })).toBe('unknown');
	});
});

describe('rate limits', () => {
	test('allow up to the limit within the window, then reset', async () => {
		vi.useFakeTimers();
		const key = `test:${Math.random()}`;
		for (let i = 0; i < 3; i++) expect(await rateLimit(key, 3, 1000)).toBe(true);
		expect(await rateLimit(key, 3, 1000)).toBe(false);
		vi.advanceTimersByTime(1001);
		expect(await rateLimit(key, 3, 1000)).toBe(true);
	});
});
