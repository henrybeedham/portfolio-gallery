import { describe, expect, test } from 'vitest';
import {
	adminAccount,
	checkCredentials,
	checkSetupCode,
	createAdminAccount,
	isSetUp,
	prepareAccount,
	sessionSecret,
	setupCode,
	updateAdminAccount,
	vapidJwk,
	verifyAdminCredentials
} from '#lib/server/account.js';
import { createAdminSession, isAdminSession } from '#lib/server/auth.js';
import { decodeExport, encodeExport, exportData, importData } from '#lib/server/data-export.js';
import { run } from '#lib/server/db.js';
import { hasSetupGrant, openBeforeSetup } from '#lib/server/setup.js';
import { configChanged, setting } from '#lib/server/snapshot.js';
import { TEST_ADMIN } from './setup.js';
import { fakeCookies, httpsUrl } from './helpers.js';

describe('the admin account', () => {
	test('is made from ADMIN_PASSWORD on first start and kept hashed', () => {
		const account = adminAccount();
		expect(account?.username).toBe(TEST_ADMIN.username);
		expect(account?.passwordHash).toMatch(/^scrypt\$/);
		expect(setting('admin')).not.toContain(TEST_ADMIN.password);
		// Made that way, there's no wizard to finish.
		expect(isSetUp()).toBe(true);
		expect(setting('setup-complete')).toBeTruthy();
	});

	test('changing the password signs every session out', async () => {
		const { cookies } = fakeCookies();
		createAdminSession({ cookies, url: httpsUrl });
		expect(isAdminSession(cookies)).toBe(true);

		await updateAdminAccount('owner', 'a-brand-new-password');
		expect(isAdminSession(cookies)).toBe(false);
		expect(await verifyAdminCredentials('owner', 'a-brand-new-password')).toBe(true);
		expect(await verifyAdminCredentials(TEST_ADMIN.username, TEST_ADMIN.password)).toBe(false);

		await updateAdminAccount(TEST_ADMIN.username, TEST_ADMIN.password);
		expect(await verifyAdminCredentials(TEST_ADMIN.username, TEST_ADMIN.password)).toBe(true);
	});

	test('new credentials are checked', () => {
		expect(checkCredentials('admin', 'long-enough-password')).toBeNull();
		expect(checkCredentials('admin', 'short')).toMatch(/10 characters/);
		expect(checkCredentials('has space', 'long-enough-password')).toMatch(/username/);
		expect(checkCredentials('', 'long-enough-password')).toMatch(/username/);
	});

	test('only one account can be created', async () => {
		expect(await createAdminAccount('intruder', 'another-long-password')).toBe(false);
		expect(adminAccount()?.username).toBe(TEST_ADMIN.username);
	});
});

describe('secrets', () => {
	test('are generated once and survive a restart', async () => {
		const session = sessionSecret();
		const vapid = JSON.stringify(vapidJwk());
		expect(session.length).toBeGreaterThan(10);
		await prepareAccount();
		expect(sessionSecret().equals(session)).toBe(true);
		expect(JSON.stringify(vapidJwk())).toBe(vapid);
	});

	test('a backup without an account or secrets (from the SQLite version) keeps them', async () => {
		const before = setting('admin');
		const secrets = setting('secrets');
		const data = decodeExport(encodeExport(await exportData()));
		const keys = data.tables.settings.columns.indexOf('key');
		data.tables.settings.rows = data.tables.settings.rows.filter(
			(row) => !['admin', 'secrets', 'setup-complete'].includes(String(row[keys]))
		);
		await importData(data);
		expect(setting('admin')).toBe(before);
		expect(setting('secrets')).toBe(secrets);
	});
});

describe('setup', () => {
	test('before there’s an account, a code is made and every page leads to /setup', async () => {
		const account = setting('admin')!;
		await run(`DELETE FROM settings WHERE key IN ('admin', 'setup-complete')`);
		await configChanged();
		try {
			expect(isSetUp()).toBe(false);
			await prepareAccount();
			// ADMIN_PASSWORD is set in the tests, so the account comes straight back…
			expect(isSetUp()).toBe(true);

			await run(`DELETE FROM settings WHERE key IN ('admin', 'setup-complete')`);
			await run(
				`INSERT INTO settings (key, value) VALUES ('setup-code', '{"code":"ABCD-EFGH-JKMN"}')`
			);
			await configChanged();
			// …so the code is checked here as the wizard would.
			expect(setupCode()).toBe('ABCD-EFGH-JKMN');
			expect(checkSetupCode('abcd efgh jkmn')).toBe(true);
			expect(checkSetupCode('ABCD-EFGH-JKMP')).toBe(false);
			expect(checkSetupCode('')).toBe(false);
			expect(hasSetupGrant(fakeCookies().cookies)).toBe(false);
		} finally {
			await run(`DELETE FROM settings WHERE key = 'setup-code'`);
			await run(`INSERT INTO settings (key, value) VALUES ('admin', ?)`, account);
			await configChanged();
		}
		expect(isSetUp()).toBe(true);
	});

	test('the wizard and what its page loads stay open before setup', () => {
		for (const open of [
			'/setup',
			'/setup/restore',
			'/_app/x.js',
			'/healthz',
			'/site/fonts/inter/a'
		]) {
			expect(openBeforeSetup(open)).toBe(true);
		}
		for (const closed of ['/', '/admin', '/admin/login', '/mcp', '/api/widget', '/setups']) {
			expect(openBeforeSetup(closed)).toBe(false);
		}
	});
});
