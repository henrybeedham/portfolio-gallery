/**
 * Moves a site from the SQLite version of the app: its `gallery.db` (or a `.db` backup from then)
 * is brought up to that version's last schema on a copy and loaded into Postgres.
 *
 * When a server starts with an empty database and finds DATA_DIR/gallery.db, it imports it
 * (`importLegacyDatabaseIfPresent`), so updating a Docker install needs nothing doing by hand. The
 * file is left where it is, untouched, in case it's ever wanted again.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { dataDir } from '../config.js';
import { get, run } from '../db.js';
import { importData, TABLES, type DataExport, type TableData, type Value } from '../data-export.js';
import { SQLITE_SCHEMA_VERSION, upgradeSqlite } from './sqlite-schema.js';

/** Where the SQLite version kept its database. */
export function legacyDatabasePath() {
	return path.join(dataDir, 'gallery.db');
}

/** Whether a file starts like a SQLite database. */
export function isSqlite(head: Buffer) {
	return head.subarray(0, 16).toString('latin1') === 'SQLite format 3\0';
}

/**
 * Reads a SQLite database from the earlier version of the app as portable data. The file itself is
 * only read: a consistent copy (including anything still in its write-ahead log) is upgraded.
 */
export function readSqliteDatabase(file: string): DataExport {
	const copy = path.join(os.tmpdir(), `gallery-import-${crypto.randomBytes(6).toString('hex')}.db`);
	try {
		const source = new DatabaseSync(file);
		try {
			source.exec(`VACUUM INTO '${copy.replaceAll("'", "''")}'`);
		} finally {
			source.close();
		}
		const db = new DatabaseSync(copy);
		try {
			upgradeSqlite(db);
			const { user_version } = db.prepare('PRAGMA user_version').get() as {
				user_version: number;
			};
			if (user_version !== SQLITE_SCHEMA_VERSION) throw new Error('The upgrade didn’t finish.');
			removeOrphans(db);
			const tables: Record<string, TableData> = {};
			for (const table of TABLES) {
				const exists = db
					.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`)
					.get(table);
				if (!exists) continue;
				const columns = (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(
					(column) => column.name
				);
				const rows = db.prepare(`SELECT * FROM ${table}`).all() as Record<string, unknown>[];
				tables[table] = {
					columns,
					rows: rows.map((row) => columns.map((column) => sqliteValue(row[column])))
				};
			}
			return {
				format: 'gallery-data',
				version: 1,
				createdAt: new Date().toISOString(),
				migrations: [],
				tables
			};
		} finally {
			db.close();
		}
	} finally {
		for (const suffix of ['', '-wal', '-shm']) fs.rmSync(copy + suffix, { force: true });
	}
}

/**
 * Rows that point at something deleted, which SQLite let through when foreign keys were off (as
 * in the one-off import from the previous gallery). Postgres would refuse them.
 */
function removeOrphans(db: DatabaseSync) {
	for (let pass = 0; pass < 10; pass++) {
		const orphans = db.prepare('PRAGMA foreign_key_check').all() as {
			table: string;
			rowid: number | null;
		}[];
		if (!orphans.length) return;
		for (const orphan of orphans) {
			if (orphan.rowid !== null) {
				db.prepare(`DELETE FROM "${orphan.table}" WHERE rowid = ?`).run(orphan.rowid);
			}
		}
	}
}

function sqliteValue(value: unknown): Value {
	if (value === null || value === undefined) return null;
	if (value instanceof Uint8Array) return Buffer.from(value);
	if (typeof value === 'bigint') return Number(value);
	if (typeof value === 'number' || typeof value === 'string') return value;
	return String(value);
}

/** Replaces the database with a SQLite database's contents. */
export async function importSqliteDatabase(file: string) {
	await importData(readSqliteDatabase(file));
}

/** Whether the database holds nothing yet: no settings, albums or jobs. */
async function databaseIsEmpty() {
	const row = await get<{ n: number }>(
		`SELECT (SELECT COUNT(*) FROM settings WHERE key NOT IN ('revision', 'app-version'))
			+ (SELECT COUNT(*) FROM albums) + (SELECT COUNT(*) FROM bookings) AS n`
	);
	return !row?.n;
}

/**
 * On a new, empty database, imports DATA_DIR/gallery.db from the SQLite version of the app if it's
 * there. Returns whether it did.
 */
export async function importLegacyDatabaseIfPresent(): Promise<boolean> {
	const file = legacyDatabasePath();
	if (!fs.existsSync(file) || !(await databaseIsEmpty())) return false;
	console.log(`[gallery] Importing ${file} from the SQLite version of the app…`);
	const started = Date.now();
	await importSqliteDatabase(file);
	await run(
		`INSERT INTO settings (key, value) VALUES ('imported-from-sqlite', ?)
		 ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
		JSON.stringify({ file, at: new Date().toISOString() })
	);
	const counts = await get<{ albums: number; photos: number }>(
		'SELECT (SELECT COUNT(*) FROM albums) AS albums, (SELECT COUNT(*) FROM photos) AS photos'
	);
	console.log(
		`[gallery] Imported ${counts?.albums ?? 0} albums and ${counts?.photos ?? 0} photos in ${Date.now() - started} ms. ${file} is left as it was.`
	);
	return true;
}
