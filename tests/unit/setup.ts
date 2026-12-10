/**
 * Runs before every unit test file. Each file gets a fresh, empty DATA_DIR (so its own database and
 * photo folders) and fixed credentials, set through SvelteKit's generated env module, which is what
 * `$app/env/private` reads from.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll } from 'vitest';
import { set_env } from '<sveltekit:generated>/env/config.js';

export const TEST_ADMIN = { username: 'admin', password: 'unit-test-password' };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-unit-'));

set_env({
	...process.env,
	DATA_DIR: dir,
	// An embedded Postgres in memory, new for each file.
	DATABASE_URL: 'memory://',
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
});
