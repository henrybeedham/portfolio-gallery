/**
 * Runs before every unit test file. Each file gets a fresh, empty DATA_DIR (its own photo folders)
 * and database, and fixed credentials, set through SvelteKit's generated env module, which is what
 * `$app/env/private` reads from.
 *
 * The database is an embedded Postgres in memory, or, with TEST_DATABASE_URL, a new database on
 * that Postgres server (CI runs the tests both ways), dropped afterwards.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { afterAll } from 'vitest';
import { set_env } from '<sveltekit:generated>/env/config.js';

export const TEST_ADMIN = { username: 'admin', password: 'unit-test-password' };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-unit-'));

const server = process.env.TEST_DATABASE_URL;
let database: string | null = null;
let databaseUrl = 'memory://';
if (server) {
	database = `gallery_unit_${crypto.randomBytes(6).toString('hex')}`;
	const admin = new pg.Client({ connectionString: server });
	await admin.connect();
	await admin.query(`CREATE DATABASE ${database}`);
	await admin.end();
	const url = new URL(server);
	url.pathname = `/${database}`;
	databaseUrl = url.toString();
}

set_env({
	...process.env,
	DATA_DIR: dir,
	DATABASE_URL: databaseUrl,
	POSTGRES_URL: '',
	IMPORT_DIR: path.join(dir, 'import'),
	ADMIN_USERNAME: TEST_ADMIN.username,
	ADMIN_PASSWORD: TEST_ADMIN.password,
	SESSION_SECRET: 'unit-test-session-secret'
});

// Before the test file is even collected: some build their cases from the configuration.
const { ready } = await import('#lib/server/ready.js');
await ready();

afterAll(async () => {
	const { closeDatabase } = await import('#lib/server/db.js');
	await closeDatabase();
	fs.rmSync(dir, { recursive: true, force: true });
	if (server && database) {
		const admin = new pg.Client({ connectionString: server });
		await admin.connect();
		await admin.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
		await admin.end();
	}
});
