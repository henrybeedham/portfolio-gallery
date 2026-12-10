/**
 * Starting a new version on an existing database with migrations to run, as every deploy that
 * ships a migration does. The backup taken before migrating once waited for the database to finish
 * opening, which was waiting for the backup, so the process exited with nothing left to do and the
 * site never came up.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startServer, type TestServer } from '../server.js';

let server: TestServer;

beforeAll(async () => {
	server = await startServer();
});

afterAll(async () => {
	await server?.stop();
});

/** Runs SQL on the server's database while it's stopped (the embedded one allows one process). */
async function sql(statements: string[]) {
	if (server.databaseUrl) {
		const client = new pg.Client({ connectionString: server.databaseUrl });
		await client.connect();
		for (const statement of statements) await client.query(statement);
		await client.end();
		return;
	}
	const db = new PGlite(path.join(server.dataDir, 'postgres'));
	for (const statement of statements) await db.query(statement);
	await db.close();
}

test('an existing site migrates, backs up first and starts', async () => {
	const backups = path.join(server.dataDir, 'backups');
	const before = fs.existsSync(backups) ? fs.readdirSync(backups) : [];

	// The database as the previous version left it: the newest migration not yet run.
	await server.restart(() =>
		sql([
			'DROP TABLE error_reports',
			`DELETE FROM schema_migrations WHERE name = '0001_error_reports'`
		])
	);

	const response = await fetch(`${server.url}/healthz`);
	expect(response.status).toBe(200);
	expect(server.output()).toMatch(/Backed up the database before updating it/);
	const added = fs.readdirSync(backups).filter((name) => !before.includes(name));
	expect(added.length).toBeGreaterThan(0);
});
