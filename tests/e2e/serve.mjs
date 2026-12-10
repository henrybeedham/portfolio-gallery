// Runs the production server for the end-to-end tests on E2E_PORT (default 4173), with a fresh
// data folder that's removed when it stops. Playwright starts and stops it (playwright.config.ts).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
if (!fs.existsSync(path.join(root, 'build', 'handler.js'))) {
	console.error('No production build found. Run `bun run build` before the end-to-end tests.');
	process.exit(1);
}

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-e2e-'));
Object.assign(process.env, {
	NODE_ENV: 'production',
	HOST: '127.0.0.1',
	PORT: process.env.E2E_PORT || '4173',
	DATA_DIR: dataDir,
	ADMIN_USERNAME: 'admin',
	ADMIN_PASSWORD: 'e2e-test-password',
	SESSION_SECRET: 'e2e-test-session-secret',
	ORIGIN: '',
	// The embedded database in the data folder, unless TEST_DATABASE_URL names a Postgres.
	DATABASE_URL: process.env.TEST_DATABASE_URL ?? '',
	POSTGRES_URL: ''
});

const cleanUp = () => fs.rmSync(dataDir, { recursive: true, force: true });
process.on('exit', cleanUp);

process.chdir(root);
await import(path.join(root, 'server.js'));
