/**
 * The pieces that leave the server: the Lightroom plugin (Lua 5.1), the Scriptable widget script,
 * Web Push, backups and the enquiry form.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import luaparse from 'luaparse';
import { storage } from '#lib/server/storage/index.js';
import { describe, expect, test } from 'vitest';
import {
	backupKey,
	createBackup,
	deleteBackup,
	listBackups,
	restoreBackup
} from '#lib/server/backups.js';
import { paths } from '#lib/server/config.js';
import { get } from '#lib/server/db.js';
import {
	createEnquiry,
	getEnquiry,
	listEnquiries,
	makeJobFromEnquiry,
	parseEnquiry,
	setEnquiryArchived,
	unreadEnquiryCount
} from '#lib/server/enquiries.js';
import { pluginBuild, pluginZip } from '#lib/server/lightroom-plugin.js';
import {
	getSettings,
	notificationOn,
	publicSettings,
	updateSettings
} from '#lib/server/settings.js';
import { saveSetting } from '#lib/server/snapshot.js';
import { notify } from '#lib/server/discord.js';
import {
	encryptPayload,
	generateVapidJwk,
	vapidAuthorization,
	vapidKeysFromJwk
} from '#lib/server/web-push.js';
import { widgetScript } from '#lib/server/widget-script.js';
import { makeAlbum } from './helpers.js';

const PLUGIN_DIR = path.resolve('lightroom/GalleryPublisher.lrplugin');
const luaFiles = fs.readdirSync(PLUGIN_DIR).filter((file) => file.endsWith('.lua'));

/** Lightroom runs Lua 5.1: anything newer (goto, //, bit operators, \u escapes) won't load. */
function parseLua51(source: string) {
	return luaparse.parse(source, { luaVersion: '5.1', comments: false, scope: false });
}

describe('Lightroom plugin', () => {
	test.each(luaFiles)('%s is valid Lua 5.1', (file) => {
		const source = fs.readFileSync(path.join(PLUGIN_DIR, file), 'utf8');
		expect(() => parseLua51(source)).not.toThrow();
	});

	test('Info.lua names the plugin’s files that exist', () => {
		const info = fs.readFileSync(path.join(PLUGIN_DIR, 'Info.lua'), 'utf8');
		for (const [, file] of info.matchAll(/["']([\w]+\.lua)["']/g)) {
			expect(luaFiles, file).toContain(file);
		}
	});

	test('the download fills in Defaults.lua safely', async () => {
		const zip = Buffer.from(
			await new Response(
				pluginZip('https://photos.example.com', 'Jane\'s \\ "Studio"\nTwo')
			).arrayBuffer()
		);
		// Find Defaults.lua's stored bytes (yazl deflates, so read the central directory and inflate).
		const zlib = await import('node:zlib');
		const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
		let offset = zip.readUInt32LE(eocd + 16);
		const files = new Map<string, string>();
		for (let i = 0; i < zip.readUInt16LE(eocd + 10); i++) {
			const method = zip.readUInt16LE(offset + 10);
			const compressed = zip.readUInt32LE(offset + 20);
			const nameLength = zip.readUInt16LE(offset + 28);
			const extra = zip.readUInt16LE(offset + 30);
			const comment = zip.readUInt16LE(offset + 32);
			const local = zip.readUInt32LE(offset + 42);
			const name = zip.subarray(offset + 46, offset + 46 + nameLength).toString();
			const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
			const data = zip.subarray(start, start + compressed);
			files.set(name, (method === 8 ? zlib.inflateRawSync(data) : data).toString());
			offset += 46 + nameLength + extra + comment;
		}
		expect([...files.keys()].sort()).toEqual(
			luaFiles.map((file) => `GalleryPublisher.lrplugin/${file}`).sort()
		);
		const defaults = files.get('GalleryPublisher.lrplugin/Defaults.lua')!;
		expect(() => parseLua51(defaults)).not.toThrow();
		expect(defaults).toContain(`serverUrl = 'https://photos.example.com'`);
		expect(defaults).toContain(`build = '${pluginBuild}'`);
		expect(defaults).toContain(`siteTitle = 'Jane\\'s \\\\ "Studio"\\nTwo'`);
	});

	test('the build fingerprint is stable', () => {
		expect(pluginBuild).toMatch(/^[0-9a-f]{12}$/);
	});
});

describe('widget script', () => {
	test('is valid JavaScript with the site and token filled in', () => {
		const script = widgetScript('https://photos.example.com', '  Jane   Doe ', 'gal_abc-123');
		expect(script).toContain('const SITE = "https://photos.example.com";');
		expect(script).toContain('const TOKEN = "gal_abc-123";');
		expect(script).toContain('widgets for Jane Doe');
		// Scriptable runs the script as the body of an async function.
		expect(() => new vm.Script(`(async () => {\n${script}\n})`)).not.toThrow();
	});

	test('anything that isn’t a token is left out, and the address is quoted', () => {
		const script = widgetScript("https://x.example/'; alert(1); '", 'Site', '"; alert(1); "');
		expect(script).toContain('const TOKEN = "";');
		expect(() => new vm.Script(`(async () => {\n${script}\n})`)).not.toThrow();
		expect(script).toContain(`const SITE = "https://x.example/'; alert(1); '";`);
	});
});

describe('Web Push', () => {
	test('a payload can be decrypted by the browser it was meant for', () => {
		const browser = crypto.createECDH('prime256v1');
		browser.generateKeys();
		const auth = crypto.randomBytes(16);
		const payload = Buffer.from(JSON.stringify({ title: 'New enquiry', body: '“Hello” £' }));
		const message = encryptPayload(payload, {
			p256dh: browser.getPublicKey().toString('base64url'),
			auth: auth.toString('base64url')
		});

		// Decrypt as RFC 8291 describes, from the browser's side.
		const salt = message.subarray(0, 16);
		const idLength = message[20];
		const serverPublic = message.subarray(21, 21 + idLength);
		const body = message.subarray(21 + idLength);
		const shared = browser.computeSecret(serverPublic);
		const hkdf = (ikm: Buffer, s: Buffer, info: Buffer, n: number) =>
			Buffer.from(crypto.hkdfSync('sha256', ikm, s, info, n));
		const ikm = hkdf(
			shared,
			auth,
			Buffer.concat([Buffer.from('WebPush: info\0'), browser.getPublicKey(), serverPublic]),
			32
		);
		const cek = hkdf(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
		const nonce = hkdf(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12);
		const decipher = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
		decipher.setAuthTag(body.subarray(-16));
		const plain = Buffer.concat([decipher.update(body.subarray(0, -16)), decipher.final()]);
		expect(plain.subarray(0, -1).equals(payload)).toBe(true);
		expect(plain.at(-1)).toBe(2);
	});

	test('refuses keys of the wrong size', () => {
		expect(() => encryptPayload(Buffer.from('x'), { p256dh: 'AAAA', auth: 'AAAA' })).toThrow();
	});

	test('the VAPID header is a valid ES256 JWT for the push service', () => {
		const keys = vapidKeysFromJwk(generateVapidJwk());
		const header = vapidAuthorization('https://push.example.net/send/abc', keys, 'mailto:a@b.c');
		const match = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(header)!;
		expect(match).toBeTruthy();
		const [, head, claims, signature, publicKey] = match;
		expect(JSON.parse(Buffer.from(claims, 'base64url').toString())).toMatchObject({
			aud: 'https://push.example.net',
			sub: 'mailto:a@b.c'
		});
		const raw = Buffer.from(publicKey, 'base64url');
		const key = crypto.createPublicKey({
			key: {
				kty: 'EC',
				crv: 'P-256',
				x: raw.subarray(1, 33).toString('base64url'),
				y: raw.subarray(33).toString('base64url')
			},
			format: 'jwk'
		});
		expect(
			crypto.verify(
				'sha256',
				Buffer.from(`${head}.${claims}`),
				{ key, dsaEncoding: 'ieee-p1363' },
				Buffer.from(signature, 'base64url')
			)
		).toBe(true);
	});
});

describe('backups', () => {
	test('make, list, restore and delete', async () => {
		const keep = await makeAlbum({ title: 'Before Backup' });
		const name = await createBackup();
		expect((await listBackups()).map((b) => b.name)).toContain(path.basename(name));
		const later = await makeAlbum({ title: 'After Backup' });
		await updateSettings({ siteTitle: 'Changed After Backup' });

		expect(await restoreBackup(path.basename(name))).toBeNull();
		expect(await get('SELECT 1 FROM albums WHERE id = ?', keep.id)).toBeTruthy();
		expect(await get('SELECT 1 FROM albums WHERE id = ?', later.id)).toBeUndefined();
		expect(getSettings().siteTitle).not.toBe('Changed After Backup');
		// The restore backed up what was there first.
		expect((await listBackups()).some((b) => b.reason === 'restore')).toBe(true);

		expect(await deleteBackup(path.basename(name))).toBe(true);
		expect(await storage().stat(backupKey(path.basename(name))!)).toBeNull();
	});

	test('names can’t reach other files', async () => {
		expect(backupKey('../gallery.db')).toBeNull();
		expect(backupKey('/etc/passwd')).toBeNull();
		expect(await deleteBackup('../gallery.db')).toBe(false);
		expect(await restoreBackup('nope.db')).toMatch(/no longer exists/);
	});

	test('a damaged backup is refused', async () => {
		const name = path.basename(await createBackup());
		fs.writeFileSync(path.join(paths.backups, name), 'not a database');
		expect(await restoreBackup(name)).toMatch(/isn’t a gallery backup/);
		// Cut short: still gzip, but not a whole backup.
		const good = fs.readFileSync(path.join(paths.backups, path.basename(await createBackup())));
		fs.writeFileSync(path.join(paths.backups, name), good.subarray(0, good.length / 2));
		expect(await restoreBackup(name)).toMatch(/isn’t a gallery backup|damaged/);
	});
});

describe('enquiries', () => {
	const form = (fields: Record<string, string>) => {
		const data = new FormData();
		for (const [key, value] of Object.entries(fields)) data.set(key, value);
		return data;
	};
	const valid = {
		name: ' Ada  Lovelace ',
		email: 'ada@example.com',
		message: 'We are planning a ball in May.'
	};

	test('the form is checked and tidied', () => {
		const result = parseEnquiry(
			form({ ...valid, eventDate: '2026-05-01', location: ' Town   Hall ' })
		);
		expect(result.ok && result.input).toMatchObject({
			name: 'Ada Lovelace',
			eventDate: '2026-05-01',
			location: 'Town Hall'
		});
		expect(parseEnquiry(form({ ...valid, name: '' }))).toMatchObject({ ok: false, field: 'name' });
		expect(parseEnquiry(form({ ...valid, email: 'not-an-email' }))).toMatchObject({
			ok: false,
			field: 'email'
		});
		expect(parseEnquiry(form({ ...valid, message: 'hi' }))).toMatchObject({
			ok: false,
			field: 'message'
		});
		expect(parseEnquiry(form({ ...valid, eventDate: 'next week' })).ok && true).toBe(true);
		const long = parseEnquiry(form({ ...valid, message: 'x'.repeat(10_000) }));
		expect(long.ok && long.input.message.length).toBe(5000);
	});

	test('new enquiries are unread until read or archived, and make one job', async () => {
		const before = await unreadEnquiryCount();
		const id = await createEnquiry(
			{
				name: 'Bo',
				email: 'bo@example.com',
				phone: '',
				eventDate: null,
				location: '',
				message: 'Hello there, a party.'
			},
			'https://x'
		);
		expect(await unreadEnquiryCount()).toBe(before + 1);
		expect((await listEnquiries())[0].id).toBe(id);
		await setEnquiryArchived(id, true);
		expect(await unreadEnquiryCount()).toBe(before);
		const job = (await makeJobFromEnquiry(id))!;
		expect(await makeJobFromEnquiry(id)).toBe(job);
		expect((await getEnquiry(id))?.bookingId).toBe(job);
		expect(await makeJobFromEnquiry(999_999)).toBeUndefined();
	});
});

describe('settings', () => {
	test('the Discord webhook never reaches the browser', async () => {
		await updateSettings({ discordWebhook: 'https://discord.com/api/webhooks/secret' });
		expect(JSON.stringify(publicSettings())).not.toContain('secret');
	});

	test('each kind of notification can be turned off', async () => {
		// A row saved before each kind had its own switch.
		const { notifications: _notifications, ...before } = getSettings();
		await saveSetting('site', JSON.stringify({ ...before, errorNotifications: false }));
		expect(getSettings().notifications.error).toBe(false);
		expect(getSettings().notifications.enquiry).toBe(true);
		expect(Object.keys(getSettings())).not.toContain('errorNotifications');
		await updateSettings({
			notifications: { ...getSettings().notifications, error: true, photoDownload: false }
		});
		expect(notificationOn('error')).toBe(true);
		expect(notificationOn('photoDownload')).toBe(false);
		await updateSettings({ features: { ...getSettings().features, enquiries: false } });
		expect(notificationOn('enquiry')).toBe(false);
		await updateSettings({ features: { ...getSettings().features, enquiries: true } });
		expect(notificationOn('enquiry')).toBe(true);
	});

	test('a notification that’s switched off isn’t sent', async () => {
		const sent: string[] = [];
		const realFetch = globalThis.fetch;
		globalThis.fetch = (async (_url: string, init: RequestInit) => {
			sent.push(String(init.body));
			return new Response(null, { status: 204 });
		}) as typeof fetch;
		try {
			await updateSettings({
				discordWebhook: 'https://discord.com/api/webhooks/1/x',
				notifications: { ...getSettings().notifications, update: true }
			});
			await notify('update', { title: 'Back online', url: '/admin' });
			expect(sent).toHaveLength(1);
			// Discord only takes a full address.
			expect(JSON.parse(sent[0]).embeds[0].url).toBeUndefined();
			await updateSettings({ notifications: { ...getSettings().notifications, update: false } });
			await notify('update', { title: 'Back online' });
			expect(sent).toHaveLength(1);
		} finally {
			globalThis.fetch = realFetch;
			await updateSettings({ discordWebhook: '' });
		}
	});

	test('unknown stored keys are dropped', async () => {
		await updateSettings({ siteTitle: 'Known' });
		expect(Object.keys(getSettings())).not.toContain('accentColour');
	});
});
