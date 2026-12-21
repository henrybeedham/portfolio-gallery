/**
 * Gets the app ready to handle requests, once per server instance: connects to the database and
 * migrates it (a backup is taken first if that changes existing data), and loads the
 * configuration (snapshot.ts). The handle hook awaits it before every request.
 */
import { dev, version } from '$app/env';
import './backups.js';
import { writeBackup } from './backups.js';
import { ensureDirs } from './config.js';
import { openDatabase, run } from './db.js';
import { prepareAccount } from './account.js';
import { notify } from './discord.js';
import { startPurging } from './cdn.js';
import { background, serverless } from './runtime.js';
import { deployedFrom, imageCommit } from './updates.js';
import { getSettings } from './settings.js';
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
	await loadSnapshot();
	await prepareAccount();
	await recordVersion();
	startPurging();
}

/**
 * Saves a backup the first time a new version of the app starts (after every deploy), then says
 * the site is back up. Only one instance does it, whichever records the new version first.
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
	// The database is migrated and the configuration loaded, so requests are being answered.
	if (changes && stored && !dev) background(announceUpdate());
}

async function announceUpdate() {
	// Only a published image or a GitHub deployment has an Updates page.
	const source = deployedFrom();
	const commit = imageCommit() ?? source?.sha;
	await notify('update', {
		title: 'Back online after an update',
		description: commit
			? `**${getSettings().siteTitle}** is running version ${commit.slice(0, 7)}.`
			: `**${getSettings().siteTitle}** is running the new version.`,
		url: imageCommit() || source ? '/admin/settings/updates' : '/admin'
	});
}
