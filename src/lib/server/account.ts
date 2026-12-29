/**
 * The admin account and the site's own secrets, kept in the database (the `admin` and `secrets`
 * settings rows) so they travel with backups and work wherever the app runs.
 *
 *  - A new site has no account: the first-run wizard (/setup) creates one, guarded by a one-off
 *    setup code printed to the server's log.
 *  - A site from before, with ADMIN_PASSWORD (or a generated DATA_DIR/.admin-password), has its
 *    account made from that the first time this version starts. The variable is ignored after that.
 *  - RESET_ADMIN_PASSWORD sets a new password on start, for when you're locked out.
 *  - The session secret and the push notification keys are generated once, or carried over from
 *    DATA_DIR/.session-secret and .vapid-key.json. SESSION_SECRET still overrides the stored one.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
	ADMIN_PASSWORD,
	ADMIN_USERNAME,
	RESET_ADMIN_PASSWORD,
	SESSION_SECRET
} from '$app/env/private';
import { dataDir } from './config.js';
import { run } from './db.js';
import { hashPassword, verifyPassword } from './passwords.js';
import { serverless } from './runtime.js';
import { configChanged, saveSetting, setting } from './snapshot.js';
import { generateVapidJwk } from './web-push.js';

export interface AdminAccount {
	username: string;
	/** scrypt, as `hashPassword` makes it. */
	passwordHash: string;
}

interface Secrets {
	/** Signs cookies, OAuth client ids and passkey user handles. */
	session: string;
	/** The push notification key pair (web-push.ts). */
	vapid: JsonWebKey;
}

/** The shortest password the wizard and Settings accept. */
export const MIN_PASSWORD_LENGTH = 10;

const WEAK_PASSWORDS = new Set(['change-me', 'changeme', 'password', 'admin']);

function parse<T>(raw: string | undefined): T | null {
	if (!raw) return null;
	try {
		return JSON.parse(raw) as T;
	} catch {
		return null;
	}
}

/* ------------------------------------------------------------------ account */

/** The admin account, or null before the site has been set up. */
export function adminAccount(): AdminAccount | null {
	const account = parse<AdminAccount>(setting('admin'));
	return account?.username && account.passwordHash ? account : null;
}

/** Whether the site has an admin account yet. Until it does, every page leads to /setup. */
export function isSetUp() {
	return adminAccount() !== null;
}

/** Why a new username or password won't do, or null. */
export function checkCredentials(username: string, password: string): string | null {
	if (!/^[\p{L}\p{N}._@+-]{1,60}$/u.test(username)) {
		return 'Use letters, numbers and . _ @ + - for the username, without spaces.';
	}
	if (password.length < MIN_PASSWORD_LENGTH) {
		return `Use at least ${MIN_PASSWORD_LENGTH} characters for the password.`;
	}
	if (WEAK_PASSWORDS.has(password.trim().toLowerCase())) return 'Choose a less guessable password.';
	return null;
}

/**
 * Creates the admin account, unless one exists already (two people finishing setup at once).
 * Returns whether this call created it.
 */
export async function createAdminAccount(username: string, password: string): Promise<boolean> {
	const account: AdminAccount = { username, passwordHash: hashPassword(password) };
	const { changes } = await run(
		`INSERT INTO settings (key, value) VALUES ('admin', ?) ON CONFLICT (key) DO NOTHING`,
		JSON.stringify(account)
	);
	await configChanged();
	return changes > 0;
}

/** Changes the username and password. Every session, on every device, is signed out. */
export async function updateAdminAccount(username: string, password: string) {
	const account: AdminAccount = { username, passwordHash: hashPassword(password) };
	await saveSetting('admin', JSON.stringify(account));
}

export async function verifyAdminCredentials(username: string, password: string) {
	const account = adminAccount();
	// Still hashes when there's no account, so the time taken doesn't say so.
	const passwordOk = await verifyPassword(password, account?.passwordHash ?? DUMMY_HASH);
	const usernameOk = account !== null && safeEqual(username, account.username);
	return passwordOk && usernameOk;
}

const DUMMY_HASH = hashPassword(crypto.randomBytes(16).toString('hex'));

function safeEqual(a: string, b: string) {
	const ha = crypto.createHash('sha256').update(a).digest();
	const hb = crypto.createHash('sha256').update(b).digest();
	return crypto.timingSafeEqual(ha, hb);
}

/* ------------------------------------------------------------------ secrets */

function secrets(): Secrets {
	const stored = parse<Secrets>(setting('secrets'));
	if (!stored?.session || !stored.vapid) {
		throw new Error('[gallery] The site’s secrets were read before they were made.');
	}
	return stored;
}

let sessionKey: { from: string; key: Buffer } | undefined;

export function sessionSecret(): Buffer {
	const value = SESSION_SECRET ?? secrets().session;
	if (sessionKey?.from !== value) sessionKey = { from: value, key: Buffer.from(value) };
	return sessionKey.key;
}

export function vapidJwk(): JsonWebKey {
	return secrets().vapid;
}

/* ------------------------------------------------------------------- setup */

/** The alphabet for setup codes: no 0/O, 1/I/L or other look-alikes. */
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

function newSetupCode() {
	const bytes = crypto.randomBytes(12);
	const chars = [...bytes].map((byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]);
	return [0, 4, 8].map((start) => chars.slice(start, start + 4).join('')).join('-');
}

/** The one-off code the wizard asks for, so only whoever can read the server's log can set it up. */
export function setupCode(): string | null {
	return parse<{ code: string }>(setting('setup-code'))?.code ?? null;
}

export function checkSetupCode(attempt: string): boolean {
	const code = setupCode();
	if (!code) return false;
	const tidy = attempt.toUpperCase().replace(/[^0-9A-Z]/g, '');
	return safeEqual(tidy, code.replace(/-/g, ''));
}

let announcedAt = 0;

/** Prints the setup code to the log (at most once a minute), and writes it to DATA_DIR. */
export function announceSetupCode() {
	const code = setupCode();
	if (!code || Date.now() - announcedAt < 60_000) return;
	announcedAt = Date.now();
	console.log(
		`\n[gallery] This site hasn’t been set up yet. Open it in a browser and enter this setup code:\n\n` +
			`    ${code}\n`
	);
	if (!serverless) {
		try {
			fs.writeFileSync(path.join(dataDir, '.setup-code'), `${code}\n`, { mode: 0o600 });
		} catch {
			// The log has it.
		}
	}
}

/** Whether the wizard's later steps (passkey, site, look…) have been finished or skipped. */
export function setupComplete() {
	return setting('setup-complete') !== undefined;
}

export async function completeSetup() {
	await saveSetting('setup-complete', new Date().toISOString());
	if (!serverless) fs.rmSync(path.join(dataDir, '.setup-code'), { force: true });
}

/* ------------------------------------------------------------------ startup */

function readFile(name: string): string | null {
	try {
		return fs.readFileSync(path.join(dataDir, name), 'utf8').trim() || null;
	} catch {
		return null;
	}
}

/**
 * At startup: makes the secrets if there are none (carrying over the files an earlier version
 * kept in DATA_DIR), makes the admin account from ADMIN_PASSWORD if there isn't one, applies
 * RESET_ADMIN_PASSWORD, and makes a setup code while there's still no account.
 */
export async function prepareAccount() {
	// Each step reads what the ones before it saved, so the configuration is reloaded as it goes.
	let changed = false;

	if (!parse<Secrets>(setting('secrets'))?.session) {
		let vapid: JsonWebKey | null = null;
		try {
			vapid = JSON.parse(readFile('.vapid-key.json') ?? 'null');
		} catch {
			vapid = null;
		}
		const created: Secrets = {
			session: readFile('.session-secret') ?? crypto.randomBytes(32).toString('hex'),
			vapid: vapid ?? generateVapidJwk()
		};
		// Another instance starting at the same moment may have won; its secrets are kept.
		await run(
			`INSERT INTO settings (key, value) VALUES ('secrets', ?) ON CONFLICT (key) DO NOTHING`,
			JSON.stringify(created)
		);
		await configChanged();
	}

	const legacyPassword = ADMIN_PASSWORD ?? readFile('.admin-password');
	if (!adminAccount() && legacyPassword) {
		if (WEAK_PASSWORDS.has(legacyPassword.trim().toLowerCase())) {
			throw new Error(
				`[gallery] ADMIN_PASSWORD is set to the placeholder "${legacyPassword}". Choose a real password, or remove ADMIN_PASSWORD and set the site up in the browser.`
			);
		}
		const username = ADMIN_USERNAME || 'admin';
		const account: AdminAccount = { username, passwordHash: hashPassword(legacyPassword) };
		await run(
			`INSERT INTO settings (key, value) VALUES ('admin', ?) ON CONFLICT (key) DO NOTHING`,
			JSON.stringify(account)
		);
		await run(
			`INSERT INTO settings (key, value) VALUES ('setup-complete', ?) ON CONFLICT (key) DO NOTHING`,
			new Date().toISOString()
		);
		console.log(
			`[gallery] The admin account “${username}” was made from ${ADMIN_PASSWORD ? 'ADMIN_PASSWORD' : '.admin-password'}. ` +
				'It’s kept in the database now: change the password under Settings → Sign-in, and remove the variable.'
		);
		await configChanged();
	} else if (adminAccount() && ADMIN_PASSWORD) {
		const account = adminAccount()!;
		if (!(await verifyPassword(ADMIN_PASSWORD, account.passwordHash))) {
			console.warn(
				'[gallery] ADMIN_PASSWORD is ignored: the admin account is kept in the database now. Change the password under Settings → Sign-in, or use RESET_ADMIN_PASSWORD if you’re locked out.'
			);
		}
	}

	if (RESET_ADMIN_PASSWORD && adminAccount()) {
		const account = adminAccount()!;
		if (!(await verifyPassword(RESET_ADMIN_PASSWORD, account.passwordHash))) {
			await run(
				`UPDATE settings SET value = ? WHERE key = 'admin'`,
				JSON.stringify({ ...account, passwordHash: hashPassword(RESET_ADMIN_PASSWORD) })
			);
			// As with a password changed under Settings: every iPhone app is signed out too.
			await run(`DELETE FROM api_tokens WHERE scope = 'app'`);
			console.warn(
				`[gallery] The admin password was reset from RESET_ADMIN_PASSWORD. Sign in as “${account.username}”, then remove the variable.`
			);
			changed = true;
		}
	}

	if (!adminAccount() && !setupCode()) {
		await run(
			`INSERT INTO settings (key, value) VALUES ('setup-code', ?) ON CONFLICT (key) DO NOTHING`,
			JSON.stringify({ code: newSetupCode(), createdAt: new Date().toISOString() })
		);
		changed = true;
	}

	if (changed) await configChanged();
	if (!adminAccount()) announceSetupCode();
}
