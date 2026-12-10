/**
 * The database: Postgres when DATABASE_URL is set (a server of your own, Neon, Supabase…), or
 * PGlite, an embedded Postgres kept in DATA_DIR, when it isn't. Both speak the same SQL.
 *
 * Queries are SQL with `?` placeholders through `run`, `get`, `all` and `insert`, or Drizzle's
 * query builder through `orm()`. Everything is async. `transaction` runs a function in one
 * transaction; queries made inside it, however deeply, join it (AsyncLocalStorage carries it).
 *
 * The schema is `schema.ts`; its migrations are the SQL files in `drizzle/`, bundled at build time
 * and applied in order when the database opens (`openDatabase`).
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite, type PgliteDatabase } from 'drizzle-orm/pglite';
import type { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import { databaseUrl, dataDir } from './config.js';
import { serverless } from './runtime.js';
import * as schema from './schema.js';

type Param = string | number | bigint | boolean | null | undefined | Buffer | Uint8Array;

interface Result<T> {
	rows: T[];
	/** Rows inserted, updated or deleted. */
	count: number;
}

interface Client {
	query<T>(text: string, params: unknown[]): Promise<Result<T>>;
}

interface Driver extends Client {
	kind: 'postgres' | 'pglite';
	transaction<T>(fn: (client: Client) => Promise<T>): Promise<T>;
	orm: NodePgDatabase<typeof schema> | PgliteDatabase<typeof schema>;
	close(): Promise<void>;
}

/** Counts and sums come back as int8 and numeric; the app wants numbers (all well within range). */
const PARSERS = {
	20: (value: string) => Number(value),
	1700: (value: string) => Number(value)
};

pg.types.setTypeParser(20, PARSERS[20]);
pg.types.setTypeParser(1700, PARSERS[1700]);

function postgresDriver(url: string): Driver {
	const pool = new pg.Pool({
		connectionString: url,
		max: Number(process.env.DATABASE_POOL_SIZE) || (serverless ? 5 : 10),
		idleTimeoutMillis: serverless ? 5_000 : 30_000
	});
	pool.on('error', (error) => console.error('[gallery] Database connection error:', error));
	// On Vercel, idle connections are closed before an instance is suspended.
	if (process.env.VERCEL) {
		void import('@vercel/functions')
			.then(({ attachDatabasePool }) => attachDatabasePool(pool))
			.catch(() => {});
	}
	const wrap = (client: pg.Pool | pg.PoolClient): Client => ({
		async query<T>(text: string, params: unknown[]) {
			const result = await client.query(text, params);
			return { rows: result.rows as T[], count: result.rowCount ?? 0 };
		}
	});
	return {
		kind: 'postgres',
		...wrap(pool),
		async transaction(fn) {
			const client = await pool.connect();
			try {
				await client.query('BEGIN');
				const result = await fn(wrap(client));
				await client.query('COMMIT');
				return result;
			} catch (error) {
				await client.query('ROLLBACK').catch(() => {});
				throw error;
			} finally {
				client.release();
			}
		},
		orm: drizzlePg(pool, { schema }),
		close: () => pool.end()
	};
}

async function pgliteDriver(location: string): Promise<Driver> {
	const { PGlite } = await import('@electric-sql/pglite');
	if (location !== 'memory://') fs.mkdirSync(location, { recursive: true });
	const db: PGlite = await PGlite.create(location, { parsers: PARSERS });
	const wrap = (client: Pick<PGlite, 'query'>): Client => ({
		async query<T>(text: string, params: unknown[]) {
			const result = await client.query<T>(text, params);
			return { rows: result.rows, count: result.affectedRows ?? 0 };
		}
	});
	return {
		kind: 'pglite',
		...wrap(db),
		transaction: (fn) => db.transaction((tx) => fn(wrap(tx))),
		orm: drizzlePglite(db, { schema }),
		close: () => db.close()
	};
}

/** Where PGlite keeps its files when DATABASE_URL isn't set. */
export function pgliteDirectory() {
	return path.join(dataDir, 'postgres');
}

async function connect(): Promise<Driver> {
	const url = databaseUrl();
	if (url && /^postgres(ql)?:\/\//.test(url)) return postgresDriver(url);
	if (url === 'memory://') return pgliteDriver('memory://');
	if (url) throw new Error(`[gallery] DATABASE_URL must be a postgres:// URL.`);
	if (serverless) {
		throw new Error(
			'[gallery] DATABASE_URL isn’t set. Serverless hosting needs a Postgres database: on Vercel, add Neon from the Storage tab (it sets DATABASE_URL) and redeploy.'
		);
	}
	return pgliteDriver(pgliteDirectory());
}

/* --------------------------------------------------------------- migrations */

/** drizzle-kit's migrations, applied in order. Each is split at its statement breakpoints. */
const MIGRATION_FILES = import.meta.glob<string>('../../../drizzle/*.sql', {
	query: '?raw',
	import: 'default',
	eager: true
});

export const MIGRATIONS = Object.entries(MIGRATION_FILES)
	.map(([file, text]) => ({ name: path.basename(file, '.sql'), text }))
	.sort((a, b) => a.name.localeCompare(b.name));

/** The schema version this build expects: how many migrations it has. */
export const SCHEMA_VERSION = MIGRATIONS.length;

/** Any number, the same for every instance, so only one migrates at a time. */
const MIGRATION_LOCK = 7_271_986;

async function migrate(driver: Driver): Promise<{ from: number; to: number }> {
	return driver.transaction(async (client) => {
		// Held until the transaction ends, so a second server starting at once waits its turn.
		await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK]);
		await client.query(
			`CREATE TABLE IF NOT EXISTS schema_migrations (
				name text PRIMARY KEY,
				applied_at timestamptz NOT NULL DEFAULT now()
			)`,
			[]
		);
		const applied = new Set(
			(await client.query<{ name: string }>('SELECT name FROM schema_migrations', [])).rows.map(
				(row) => row.name
			)
		);
		const from = applied.size;
		for (const migration of MIGRATIONS) {
			if (applied.has(migration.name)) continue;
			for (const statement of migration.text.split('--> statement-breakpoint')) {
				if (statement.trim()) await client.query(statement, []);
			}
			await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [migration.name]);
		}
		return { from, to: MIGRATIONS.length };
	});
}

/* --------------------------------------------------------------- connection */

let opening: Promise<Driver> | undefined;
let driver: Driver | undefined;

/** Runs before migrations that change an existing database (backups.ts registers it). */
let beforeMigrating: (() => Promise<void>) | undefined;

export function onBeforeMigrating(hook: () => Promise<void>) {
	beforeMigrating = hook;
}

async function open(): Promise<Driver> {
	const instance = await connect();
	driver = instance;
	try {
		const pending = await pendingMigrations(instance);
		if (pending.existing && pending.count && beforeMigrating) await beforeMigrating();
		await migrate(instance);
	} catch (error) {
		driver = undefined;
		await instance.close().catch(() => {});
		throw error;
	}
	return instance;
}

/** How many migrations haven't run, and whether there's a database there already. */
async function pendingMigrations(instance: Driver) {
	const table = await instance.query<{ exists: boolean }>(
		`SELECT to_regclass('schema_migrations') IS NOT NULL AS exists`,
		[]
	);
	if (!table.rows[0]?.exists) return { existing: false, count: MIGRATIONS.length };
	const { rows } = await instance.query<{ name: string }>('SELECT name FROM schema_migrations', []);
	const applied = new Set(rows.map((row) => row.name));
	return { existing: true, count: MIGRATIONS.filter((m) => !applied.has(m.name)).length };
}

/** Connects and brings the schema up to date, once; every query waits for it. */
export function openDatabase(): Promise<void> {
	opening ??= open().catch((error) => {
		opening = undefined;
		throw error;
	});
	return opening.then(() => undefined);
}

/**
 * The connection, without waiting for the migrations once it's made: the backup before migrating
 * runs inside `open()`, so waiting for `opening` there would wait for itself, and the process would
 * exit with nothing left to do. Requests can't get here early; they wait for `ready()`.
 */
async function connected(): Promise<Driver> {
	if (driver) return driver;
	await openDatabase();
	return driver!;
}

async function current(): Promise<Client> {
	return transactionClient.getStore() ?? connected();
}

// server.js calls this on SIGTERM, so the embedded database is closed cleanly.
(globalThis as { __galleryShutdown?: () => Promise<void> }).__galleryShutdown = () =>
	closeDatabase();

/** Closes the connection (tests, and shutting down). The next query opens it again. */
export async function closeDatabase() {
	const instance = opening ? await opening.catch(() => undefined) : driver;
	opening = undefined;
	driver = undefined;
	statements.clear();
	await instance?.close();
}

/** Which kind of database this is, for the Backups page and diagnostics. */
export async function databaseKind(): Promise<Driver['kind']> {
	return (await connected()).kind;
}

/** Drizzle's query builder, for code that prefers it to SQL. */
export async function orm() {
	return (await connected()).orm;
}

/* ------------------------------------------------------------------ queries */

const statements = new Map<string, string>();

/**
 * `?` placeholders become Postgres's `$1`, `$2`…, leaving question marks in quoted strings,
 * identifiers and comments alone.
 */
export function toPostgres(sql: string): string {
	let text = statements.get(sql);
	if (text !== undefined) return text;
	let out = '';
	let n = 0;
	for (let i = 0; i < sql.length; i++) {
		const c = sql[i];
		if (c === "'" || c === '"') {
			const end = sql.indexOf(c, i + 1);
			const stop = end < 0 ? sql.length : end;
			out += sql.slice(i, stop + 1);
			i = stop;
		} else if (c === '-' && sql[i + 1] === '-') {
			const end = sql.indexOf('\n', i);
			const stop = end < 0 ? sql.length : end;
			out += sql.slice(i, stop);
			i = stop - 1;
		} else if (c === '?') {
			out += `$${++n}`;
		} else {
			out += c;
		}
	}
	text = out;
	// Queries with variable-length IN lists make many distinct strings; keep the cache bounded.
	if (statements.size > 1000) statements.clear();
	statements.set(sql, text);
	return text;
}

function normalise(params: Param[]): unknown[] {
	return params.map((value) => {
		if (value === undefined) return null;
		if (typeof value === 'boolean') return value ? 1 : 0;
		if (value instanceof Uint8Array && !Buffer.isBuffer(value)) return Buffer.from(value);
		return value;
	});
}

async function query<T>(sql: string, params: Param[]): Promise<Result<T>> {
	const client = await current();
	const text = toPostgres(sql);
	try {
		return await client.query<T>(text, normalise(params));
	} catch (error) {
		// Postgres's message alone rarely says which query it was.
		if (error && typeof error === 'object') {
			Object.defineProperty(error, 'query', { value: text.replace(/\s+/g, ' ').trim() });
			if (process.env.NODE_ENV !== 'production' || process.env.DEBUG_SQL) {
				console.warn(
					`[gallery] Query failed: ${(error as Error).message}\n  ${(error as { query: string }).query}`
				);
			}
		}
		throw error;
	}
}

/** Runs a statement, returning how many rows it changed. */
export async function run(sql: string, ...params: Param[]): Promise<{ changes: number }> {
	const result = await query(sql, params);
	return { changes: result.count };
}

/** Runs an INSERT and returns the new row's id (it adds `RETURNING id`). */
export async function insert(sql: string, ...params: Param[]): Promise<number> {
	const result = await query<{ id: number }>(`${sql} RETURNING id`, params);
	return result.rows[0].id;
}

export async function get<T>(sql: string, ...params: Param[]): Promise<T | undefined> {
	return (await query<T>(sql, params)).rows[0];
}

export async function all<T>(sql: string, ...params: Param[]): Promise<T[]> {
	return (await query<T>(sql, params)).rows;
}

const transactionClient = new AsyncLocalStorage<Client>();

/** Runs `fn` inside a transaction. Nested calls join the outer transaction. */
export async function transaction<T>(fn: () => Promise<T>): Promise<T> {
	if (transactionClient.getStore()) return fn();
	const instance = await connected();
	return instance.transaction((client) => transactionClient.run(client, fn));
}

/**
 * Builds `?, ?, ?` for an IN list. An empty list is `NULL`, which Postgres accepts (it refuses
 * `IN ()`) and which matches nothing. Never use it with NOT IN: that matches nothing either.
 */
export function placeholders(count: number) {
	return count ? new Array(count).fill('?').join(', ') : 'NULL';
}
