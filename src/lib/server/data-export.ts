/**
 * The whole database as portable data: every table's rows, which any Postgres the app runs on (or
 * the embedded one) can load. Backups are this, gzipped JSON, and so is the import of a database
 * from the SQLite version of the app (legacy/import.ts), so moving between hosts or databases is a
 * backup and a restore.
 */
import { gunzipSync, gzipSync } from 'node:zlib';
import { all, MIGRATIONS, run, transaction } from './db.js';
import { loadSnapshot } from './snapshot.js';

/** Every table, parents before the tables that refer to them, so rows load in this order. */
export const TABLES = [
	'settings',
	'albums',
	'sections',
	'photos',
	'tags',
	'photo_tags',
	'album_daily_stats',
	'traffic_daily',
	'billing_addresses',
	'bookings',
	'booking_albums',
	'invoices',
	'invoice_bookings',
	'api_tokens',
	'push_subscriptions',
	'enquiries',
	'passkeys',
	'themes',
	'fonts',
	'font_files',
	'legacy_import_map'
] as const;

/** Tables whose `id` is generated, whose counters must carry on after the highest one loaded. */
const IDENTITY_TABLES = new Set([
	'albums',
	'sections',
	'photos',
	'tags',
	'billing_addresses',
	'bookings',
	'invoices',
	'api_tokens',
	'push_subscriptions',
	'enquiries',
	'font_files'
]);

/**
 * Settings rows that belong to the installation rather than its content, so a restore keeps the
 * ones already here: the configuration revision, the app version (snapshot.ts, ready.ts), an
 * unused setup code (account.ts), where files are kept (storage/), which the files themselves
 * don't move with a restore, and the GitHub token for updates (updates.ts). Backups leave them out.
 */
export const LOCAL_SETTINGS = new Set([
	'revision',
	'app-version',
	'setup-code',
	'storage',
	'updates'
]);

/**
 * Settings rows a restore takes from the backup when it has them, and otherwise keeps: the admin
 * account and the site's secrets (account.ts), which backups from the SQLite version lack.
 */
const KEPT_IF_MISSING = new Set(['admin', 'secrets', 'setup-complete']);

export type Value = string | number | null | Buffer;

export interface TableData {
	columns: string[];
	rows: Value[][];
}

export interface DataExport {
	format: 'gallery-data';
	version: 1;
	createdAt: string;
	/** The migrations the database had run, for checking a restore. */
	migrations: string[];
	tables: Record<string, TableData>;
}

export async function exportData(): Promise<DataExport> {
	const tables: Record<string, TableData> = {};
	let migrations: string[] = [];
	await transaction(async () => {
		// One snapshot of every table, even while the site is in use.
		await run('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
		// What this database has run, which is fewer than the build has in the backup before migrating.
		migrations = (
			await all<{ name: string }>('SELECT name FROM schema_migrations ORDER BY name')
		).map((row) => row.name);
		for (const table of TABLES) {
			const columns = await tableColumns(table);
			const rows = await all<Record<string, unknown>>(
				`SELECT * FROM ${table} ORDER BY ${columns.includes('id') ? 'id' : '1'}`
			);
			tables[table] = {
				columns,
				rows: rows.map((row) => columns.map((column) => toValue(row[column])))
			};
		}
	});
	return {
		format: 'gallery-data',
		version: 1,
		createdAt: new Date().toISOString(),
		migrations,
		tables
	};
}

function toValue(value: unknown): Value {
	if (value === null || value === undefined) return null;
	if (value instanceof Uint8Array) return Buffer.from(value);
	if (typeof value === 'number' || typeof value === 'string') return value;
	if (typeof value === 'bigint') return Number(value);
	if (typeof value === 'boolean') return value ? 1 : 0;
	return String(value);
}

/**
 * Read each time rather than cached: the backup before migrating sees the old columns, and later
 * backups in the same process must see the new ones.
 */
async function tableColumns(table: string): Promise<string[]> {
	const rows = await all<{ column_name: string }>(
		`SELECT column_name FROM information_schema.columns
		 WHERE table_schema = current_schema() AND table_name = ? ORDER BY ordinal_position`,
		table
	);
	return rows.map((row) => row.column_name);
}

/** Postgres takes at most 65,535 parameters in one statement. */
const MAX_PARAMS = 30_000;

/**
 * Replaces everything in the database with `data`. Columns the database doesn't have (any more)
 * are left out and ones the data lacks get their defaults, so data from an earlier version loads.
 * Settings rows in LOCAL_SETTINGS keep their current values, and those in KEPT_IF_MISSING do unless
 * the data has its own.
 */
export async function importData(data: DataExport) {
	await transaction(async () => {
		const keys = [...LOCAL_SETTINGS, ...KEPT_IF_MISSING];
		const current = await all<{ key: string; value: string }>(
			`SELECT key, value FROM settings WHERE key IN (${keys.map(() => '?').join(', ')})`,
			...keys
		);
		const settingsData = data.tables.settings;
		const incoming = new Set(
			settingsData?.rows.map((row) => String(row[settingsData.columns.indexOf('key')])) ?? []
		);
		const kept = current.filter((row) => LOCAL_SETTINGS.has(row.key) || !incoming.has(row.key));
		await run(`TRUNCATE ${TABLES.join(', ')} RESTART IDENTITY CASCADE`);
		for (const table of TABLES) {
			const source = data.tables[table];
			if (!source?.rows.length) continue;
			const existing = new Set(await tableColumns(table));
			const picks = source.columns
				.map((column, index) => ({ column, index }))
				.filter(({ column }) => existing.has(column));
			if (!picks.length) continue;
			let rows = source.rows;
			if (table === 'settings') {
				const keyIndex = source.columns.indexOf('key');
				rows = rows.filter((row) => !LOCAL_SETTINGS.has(String(row[keyIndex])));
			}
			const perStatement = Math.max(1, Math.floor(MAX_PARAMS / picks.length));
			const columnList = picks.map(({ column }) => `"${column}"`).join(', ');
			const rowPlaceholders = `(${picks.map(() => '?').join(', ')})`;
			for (let start = 0; start < rows.length; start += perStatement) {
				const batch = rows.slice(start, start + perStatement);
				await run(
					`INSERT INTO ${table} (${columnList}) VALUES ${batch.map(() => rowPlaceholders).join(', ')}`,
					...batch.flatMap((row) => picks.map(({ index }) => row[index]))
				);
			}
		}
		for (const row of kept) {
			await run('INSERT INTO settings (key, value) VALUES (?, ?)', row.key, row.value);
		}
		for (const table of IDENTITY_TABLES) {
			await run(
				`SELECT setval(pg_get_serial_sequence('${table}', 'id'), COALESCE(MAX(id), 1), MAX(id) IS NOT NULL)
				 FROM ${table}`
			);
		}
	});
	// Settings, themes and fonts all came with it.
	await loadSnapshot();
}

/* ------------------------------------------------------------ file format */

/** As stored and downloaded: gzipped JSON, with binary columns as base64. */
export function encodeExport(data: DataExport): Buffer {
	const json = JSON.stringify(data, (_key, value) => {
		if (
			value &&
			typeof value === 'object' &&
			value.type === 'Buffer' &&
			Array.isArray(value.data)
		) {
			return { $base64: Buffer.from(value.data).toString('base64') };
		}
		return value;
	});
	return gzipSync(json);
}

export function decodeExport(file: Buffer): DataExport {
	let text: string;
	try {
		text = gunzipSync(file).toString('utf8');
	} catch {
		throw new Error('That file isn’t a gallery backup.');
	}
	let parsed: DataExport;
	try {
		parsed = JSON.parse(text, (_key, value) =>
			value && typeof value === 'object' && typeof value.$base64 === 'string'
				? Buffer.from(value.$base64, 'base64')
				: value
		);
	} catch {
		throw new Error('That backup is damaged.');
	}
	if (parsed?.format !== 'gallery-data' || typeof parsed.tables !== 'object') {
		throw new Error('That file isn’t a gallery backup.');
	}
	if (parsed.version > 1) throw new Error('That backup was made by a newer version of the app.');
	const known = new Set(MIGRATIONS.map((m) => m.name));
	if (parsed.migrations?.some((name) => !known.has(name))) {
		throw new Error('That backup was made by a newer version of the app.');
	}
	return parsed;
}

/** Whether a file is gzipped (a backup) rather than a SQLite database. */
export function isGzip(head: Buffer) {
	return head[0] === 0x1f && head[1] === 0x8b;
}
