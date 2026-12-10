/**
 * Database backups: listed, made by hand, downloaded, restored and deleted from the Backups page.
 * One is saved automatically before migrations change the database and after each update
 * (ready.ts). A backup is the database as portable data (data-export.ts), so it restores into any
 * Postgres the app runs on. Backups from the SQLite version of the app (`.db`) still restore,
 * through the importer.
 *
 * A full copy with the original photos and videos is only ever streamed as a download, never
 * stored, so it doesn't double the disk space.
 */
import fsp from 'node:fs/promises';
import { all } from './db.js';
import { onBeforeMigrating } from './db.js';
import { decodeExport, encodeExport, exportData, importData, isGzip } from './data-export.js';
import { tempFile } from './images.js';
import { importSqliteDatabase, isSqlite } from './legacy/import.js';
import { hasSnapshot, loadSnapshot } from './snapshot.js';
import { keys, storage } from './storage/index.js';
import { photoZipFiles, zipResponse, type ZipFile } from './zip.js';
import type { PhotoRow } from './photos.js';
import { todayIso } from '#lib/utils.js';

export type BackupReason = 'update' | 'manual' | 'restore' | 'upload';

export interface Backup {
	name: string;
	reason: BackupReason;
	createdAt: string;
	size: number;
	/** From the SQLite version of the app. */
	legacy: boolean;
}

export const BACKUP_NAME =
	/^gallery-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)-(update|manual|restore|upload)\.(json\.gz|db)$/;

/** Backups taken automatically (before an update or a restore); older ones are deleted. */
const KEEP_AUTOMATIC = 10;

export async function listBackups(): Promise<Backup[]> {
	const found: Backup[] = [];
	for await (const object of storage().list('backups/')) {
		const name = object.key.slice('backups/'.length);
		const match = BACKUP_NAME.exec(name);
		if (!match) continue;
		const createdAt = match[1].replace(/T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, 'T$1:$2:$3.$4Z');
		found.push({
			name,
			reason: match[2] as BackupReason,
			createdAt,
			size: object.size,
			legacy: match[3] === 'db'
		});
	}
	return found.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** A backup's storage key, or null for any name that isn't one, so names can't reach other files. */
export function backupKey(name: string): string | null {
	return BACKUP_NAME.test(name) ? keys.backup(name) : null;
}

function newName(reason: BackupReason, ext = 'json.gz') {
	return `gallery-${new Date().toISOString().replace(/[:.]/g, '-')}-${reason}.${ext}`;
}

/** Saves the database as it is now. Returns the backup's name. */
export async function writeBackup(reason: BackupReason): Promise<string> {
	const data = encodeExport(await exportData());
	const name = newName(reason);
	await storage().put(keys.backup(name), data, { contentType: 'application/gzip' });
	await pruneAutomatic();
	return name;
}

async function pruneAutomatic() {
	const automatic = (await listBackups()).filter(
		(backup) => backup.reason === 'update' || backup.reason === 'restore'
	);
	const old = automatic.slice(KEEP_AUTOMATIC).map((backup) => keys.backup(backup.name));
	if (old.length) await storage().delete(old);
}

// Before migrations change a database that has data in it.
onBeforeMigrating(async () => {
	// This runs before ready() has loaded the configuration, which says where backups are kept
	// (the storage row). The tables it reads are all in the first migration, so they're there.
	if (!hasSnapshot()) await loadSnapshot();
	const name = await writeBackup('update');
	console.log(`[gallery] Backed up the database before updating it: ${name}`);
});

export function createBackup() {
	return writeBackup('manual');
}

export async function deleteBackup(name: string): Promise<boolean> {
	const key = backupKey(name);
	if (!key || !(await storage().stat(key))) return false;
	await storage().delete([key]);
	return true;
}

/**
 * Replaces the database with a backup's contents (a backup from this version, or a `.db` from the
 * SQLite version), after backing up the database as it is. Returns why it couldn't, if it couldn't.
 */
async function restoreData(data: Buffer): Promise<string | null> {
	const head = data.subarray(0, 16);
	try {
		if (isGzip(head)) {
			const decoded = decodeExport(data);
			await writeBackup('restore');
			await importData(decoded);
		} else if (isSqlite(head)) {
			await writeBackup('restore');
			// SQLite opens files, not buffers.
			const file = tempFile('db');
			try {
				await fsp.writeFile(file, data);
				await importSqliteDatabase(file);
			} finally {
				await fsp.rm(file, { force: true });
			}
		} else {
			return 'That file isn’t a gallery backup.';
		}
	} catch (error) {
		console.warn('[gallery] Restore failed:', error);
		return (error as Error).message || 'That backup couldn’t be restored.';
	}
	await loadSnapshot();
	return null;
}

/** Restores a stored backup. Returns why it couldn't, if it couldn't. */
export async function restoreBackup(name: string): Promise<string | null> {
	const key = backupKey(name);
	const data = key ? await storage().read(key) : null;
	if (!data) return 'That backup no longer exists.';
	return restoreData(data);
}

/** Keeps an uploaded backup file with the others, so it can be restored. Returns its name. */
export async function saveUploadedBackup(data: Buffer): Promise<string> {
	const head = data.subarray(0, 16);
	const ext = isGzip(head) ? 'json.gz' : isSqlite(head) ? 'db' : null;
	if (!ext) throw new Error('That file isn’t a gallery backup.');
	if (ext === 'json.gz') decodeExport(data);
	const name = newName('upload', ext);
	await storage().put(keys.backup(name), data, {
		contentType: ext === 'db' ? 'application/vnd.sqlite3' : 'application/gzip'
	});
	return name;
}

/**
 * Everything needed to rebuild the site, as one ZIP: the database (as a backup), every original
 * photo and video, and the hero image. Themes and uploaded fonts are in the database. Thumbnails
 * are left out; they're made again when needed.
 */
export async function everythingResponse(request: Request): Promise<Response> {
	const database = encodeExport(await exportData());
	const photos = await all<PhotoRow>('SELECT * FROM photos ORDER BY id');
	const originals = photoZipFiles(photos).map((file, i) =>
		'key' in file ? { ...file, name: `photos/originals/${photos[i].key}.${photos[i].ext}` } : file
	);
	const hero: ZipFile[] = [];
	for (const size of ['large', 'small'] as const) {
		const info = await storage().stat(keys.hero(size));
		if (info)
			hero.push({ name: keys.hero(size), key: keys.hero(size), ...info, mtime: info.modified });
	}
	const files: ZipFile[] = [
		{ name: `gallery-${todayIso()}.json.gz`, data: database },
		...originals,
		...hero
	];
	// The database copy is new each time, so this archive can't be resumed.
	return zipResponse(request, files, `Gallery backup ${todayIso()}.zip`, { resumable: false });
}
