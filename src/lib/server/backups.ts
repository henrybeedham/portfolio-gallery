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
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { paths } from './config.js';
import { onBeforeMigrating } from './db.js';
import { decodeExport, encodeExport, exportData, importData, isGzip } from './data-export.js';
import { importSqliteDatabase, isSqlite } from './legacy/import.js';
import { loadSnapshot } from './snapshot.js';
import { zipResponse, type ZipFile } from './zip.js';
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

export function listBackups(): Backup[] {
	let names: string[];
	try {
		names = fs.readdirSync(paths.backups);
	} catch {
		return [];
	}
	return names
		.flatMap((name) => {
			const match = BACKUP_NAME.exec(name);
			if (!match) return [];
			const createdAt = match[1].replace(/T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, 'T$1:$2:$3.$4Z');
			const size = fs.statSync(path.join(paths.backups, name)).size;
			return [
				{
					name,
					reason: match[2] as BackupReason,
					createdAt,
					size,
					legacy: match[3] === 'db'
				}
			];
		})
		.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** The file for a backup, or null for any name that isn't one, so names can't reach other files. */
export function backupPath(name: string): string | null {
	if (!BACKUP_NAME.test(name)) return null;
	const file = path.join(paths.backups, name);
	return fs.existsSync(file) ? file : null;
}

function newName(reason: BackupReason, ext = 'json.gz') {
	return `gallery-${new Date().toISOString().replace(/[:.]/g, '-')}-${reason}.${ext}`;
}

/** Saves the database as it is now. Returns the backup's name. */
export async function writeBackup(reason: BackupReason): Promise<string> {
	const data = encodeExport(await exportData());
	await fsp.mkdir(paths.backups, { recursive: true });
	const name = newName(reason);
	const file = path.join(paths.backups, name);
	await fsp.writeFile(`${file}.part`, data);
	await fsp.rename(`${file}.part`, file);
	await pruneAutomatic();
	return name;
}

async function pruneAutomatic() {
	const automatic = (await fsp.readdir(paths.backups))
		.filter((name) => BACKUP_NAME.exec(name)?.[2].match(/^(update|restore)$/))
		.sort()
		.reverse();
	for (const name of automatic.slice(KEEP_AUTOMATIC)) {
		await fsp.rm(path.join(paths.backups, name), { force: true });
	}
}

// Before migrations change a database that has data in it.
onBeforeMigrating(async () => {
	const name = await writeBackup('update');
	console.log(`[gallery] Backed up the database before updating it: ${name}`);
});

export function createBackup() {
	return writeBackup('manual');
}

export function deleteBackup(name: string): boolean {
	const file = backupPath(name);
	if (!file) return false;
	fs.rmSync(file, { force: true });
	return true;
}

/**
 * Replaces the database with a backup file's contents (a backup from this version, or a `.db` from
 * the SQLite version), after backing up the database as it is. Returns why it couldn't, if it
 * couldn't.
 */
export async function restoreFile(file: string): Promise<string | null> {
	const handle = await fsp.open(file, 'r');
	const head = Buffer.alloc(16);
	try {
		await handle.read(head, 0, 16, 0);
	} finally {
		await handle.close();
	}
	try {
		if (isGzip(head)) {
			const data = decodeExport(await fsp.readFile(file));
			await writeBackup('restore');
			await importData(data);
		} else if (isSqlite(head)) {
			await writeBackup('restore');
			await importSqliteDatabase(file);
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
	const file = backupPath(name);
	if (!file) return 'That backup no longer exists.';
	return restoreFile(file);
}

/** Keeps an uploaded backup file with the others, so it can be restored. Returns its name. */
export async function saveUploadedBackup(data: Buffer): Promise<string> {
	const head = data.subarray(0, 16);
	const ext = isGzip(head) ? 'json.gz' : isSqlite(head) ? 'db' : null;
	if (!ext) throw new Error('That file isn’t a gallery backup.');
	if (ext === 'json.gz') decodeExport(data);
	await fsp.mkdir(paths.backups, { recursive: true });
	const name = newName('upload', ext);
	await fsp.writeFile(path.join(paths.backups, name), data);
	return name;
}

async function filesUnder(dir: string, prefix: string): Promise<ZipFile[]> {
	try {
		const names = await fsp.readdir(dir, { recursive: true });
		const files: ZipFile[] = [];
		for (const name of names.sort()) {
			const file = path.join(dir, name);
			if ((await fsp.stat(file)).isFile()) {
				files.push({ name: `${prefix}/${name.split(path.sep).join('/')}`, file });
			}
		}
		return files;
	} catch {
		return [];
	}
}

/**
 * Everything needed to rebuild the site, as one ZIP: the database (as a backup), every original
 * photo and video, and the hero image. Themes and uploaded fonts are in the database. Thumbnails
 * are left out; they're made again when needed.
 */
export async function everythingResponse(request: Request): Promise<Response> {
	const database = encodeExport(await exportData());
	const files: ZipFile[] = [
		{ name: `gallery-${todayIso()}.json.gz`, data: database },
		...(await filesUnder(paths.originals, 'photos/originals')),
		...(await filesUnder(paths.site, 'site'))
	];
	// The database copy is new each time, so this archive can't be resumed.
	return zipResponse(request, files, `Gallery backup ${todayIso()}.zip`, { resumable: false });
}
