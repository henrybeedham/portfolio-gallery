/**
 * Gets the app ready to handle requests, once per server instance: connects to the database and
 * migrates it (a backup is taken first if that changes existing data), imports a SQLite database
 * from the previous version of the app if this is a fresh database beside one, and loads the
 * configuration (snapshot.ts). The handle hook awaits it before every request.
 */
import { version } from '$app/env';
import './backups.js';
import { writeBackup } from './backups.js';
import { ensureDirs } from './config.js';
import { openDatabase, run } from './db.js';
import { importLegacyDatabaseIfPresent } from './legacy/import.js';
import { prepareAccount } from './account.js';
import { background, serverless } from './runtime.js';
import { loadSnapshot, setting } from './snapshot.js';

let starting: Promise<void> | undefined;

export function ready(): Promise<void> {
	starting ??= start().catch((error) => {
		starting = undefined;
		throw error;
	});
	return starting;
}

async function start() {
	if (!serverless) ensureDirs();
	await openDatabase();
	await importLegacyDatabaseIfPresent();
	await loadSnapshot();
	await prepareAccount();
	await recordVersion();
}

/**
 * Saves a backup the first time a new version of the app starts (after every deploy). Only one
 * instance does it, whichever records the new version first.
 */
async function recordVersion() {
	const stored = setting('app-version');
	if (stored === version) return;
	const { changes } = stored
		? await run(
				`UPDATE settings SET value = ? WHERE key = 'app-version' AND value = ?`,
				version,
				stored
			)
		: await run(
				`INSERT INTO settings (key, value) VALUES ('app-version', ?) ON CONFLICT (key) DO NOTHING`,
				version
			);
	if (changes && stored) {
		const backup = writeBackup('update').catch((error) =>
			console.warn('[gallery] Couldn’t back up the database after the update:', error)
		);
		// A serverless instance carries on with the request and finishes the backup after it.
		if (serverless) background(backup);
		else await backup;
	}
	await loadSnapshot();
}
