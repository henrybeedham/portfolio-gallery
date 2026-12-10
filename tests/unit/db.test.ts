import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, test } from 'vitest';
import {
	listBackups,
	restoreBackup,
	saveUploadedBackup,
	writeBackup
} from '#lib/server/backups.js';
import { dataDir, paths } from '#lib/server/config.js';
import {
	decodeExport,
	encodeExport,
	exportData,
	importData,
	TABLES
} from '#lib/server/data-export.js';
import {
	all,
	get,
	insert,
	MIGRATIONS,
	placeholders,
	run,
	SCHEMA_VERSION,
	toPostgres,
	transaction
} from '#lib/server/db.js';
import { importLegacyDatabaseIfPresent, importSqliteDatabase } from '#lib/server/legacy/import.js';
import { BASELINE, BASELINE_VERSION } from '#lib/server/legacy/sqlite-schema.js';
import { getSettings } from '#lib/server/settings.js';
import { setting } from '#lib/server/snapshot.js';

/** A SQLite database from the previous version of the app, at its baseline, with some data in it. */
function legacyDatabase(file: string) {
	fs.rmSync(file, { force: true });
	const db = new DatabaseSync(file);
	db.exec(BASELINE);
	db.exec(`PRAGMA user_version = ${BASELINE_VERSION}`);
	db.exec(`
		INSERT INTO albums (title, slug, show_on_home, show_on_galleries) VALUES
			('Listed', 'listed', 0, 1), ('Hidden', 'hidden', 0, 0);
		INSERT INTO photos (album_id, key, ext, original_name, mime, width, height, size)
			VALUES (1, 'aaaaaaaaaaaaaaaa', 'jpg', 'a.jpg', 'image/jpeg', 10, 10, 3000000000);
		INSERT INTO tags (album_id, name) VALUES (1, 'Portraits');
		INSERT INTO photo_tags (photo_id, tag_id) VALUES (1, 1);
		INSERT INTO bookings (title, client, starts_at, status) VALUES ('Ball', 'Client', '2026-03-01', 'confirmed');
		INSERT INTO invoices (number, issue_date, bill_to_name, items, total)
			VALUES ('12345678', '2026-03-02', 'Client', '[]', 1000);
		INSERT INTO invoice_bookings (invoice_id, booking_id) VALUES (1, 1);
		INSERT INTO settings (key, value) VALUES ('site', '{"siteTitle":"Old Site"}');
	`);
	db.close();
	return file;
}

describe('a new database', () => {
	test('has run every migration', async () => {
		const rows = await all<{ name: string }>('SELECT name FROM schema_migrations ORDER BY name');
		expect(rows.map((row) => row.name)).toEqual(MIGRATIONS.map((m) => m.name));
		expect(SCHEMA_VERSION).toBe(MIGRATIONS.length);
	});

	test('has every table that backups copy', async () => {
		for (const table of TABLES) {
			expect(await get(`SELECT to_regclass(?) AS t`, table)).toEqual({ t: table });
		}
	});

	test('records the app version, for the backup after each deploy', () => {
		expect(setting('app-version')).toBeTruthy();
	});

	test('fills in times as ISO strings, like the app writes them', async () => {
		const id = await insert(`INSERT INTO albums (title, slug) VALUES ('Time', 'time')`);
		const row = await get<{ created_at: string }>('SELECT created_at FROM albums WHERE id = ?', id);
		expect(row?.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
		await run('DELETE FROM albums WHERE id = ?', id);
	});
});

describe('helpers', () => {
	test('? placeholders become numbered ones, except in strings and comments', () => {
		expect(toPostgres('SELECT ? , ?')).toBe('SELECT $1 , $2');
		expect(toPostgres(`SELECT '?', "a?b", ? -- what?\n, ?`)).toBe(
			`SELECT '?', "a?b", $1 -- what?\n, $2`
		);
	});

	test('booleans become 0/1 and undefined becomes NULL', async () => {
		const id = await insert(
			'INSERT INTO albums (title, slug, is_public, album_date) VALUES (?, ?, ?, ?)',
			'Helpers',
			'helpers',
			false,
			undefined
		);
		expect(await get('SELECT is_public, album_date FROM albums WHERE id = ?', id)).toEqual({
			is_public: 0,
			album_date: null
		});
	});

	test('counts and sums come back as numbers', async () => {
		const row = await get<{ n: unknown; s: unknown }>(
			'SELECT COUNT(*) AS n, COALESCE(SUM(views), 0) AS s FROM albums'
		);
		expect(typeof row?.n).toBe('number');
		expect(typeof row?.s).toBe('number');
	});

	test('a failed transaction rolls back, including nested calls', async () => {
		const count = async () => (await get<{ n: number }>('SELECT COUNT(*) AS n FROM albums'))!.n;
		const before = await count();
		await expect(
			transaction(async () => {
				await run("INSERT INTO albums (title, slug) VALUES ('T1', 't1')");
				await transaction(() => run("INSERT INTO albums (title, slug) VALUES ('T2', 't2')"));
				throw new Error('stop');
			})
		).rejects.toThrow('stop');
		expect(await count()).toBe(before);
		await transaction(() => run("INSERT INTO albums (title, slug) VALUES ('T3', 't3')"));
		expect(await count()).toBe(before + 1);
	});

	test('queries outside a transaction wait for it rather than joining it', async () => {
		let release!: () => void;
		const gate = new Promise<void>((resolve) => (release = resolve));
		const inside = transaction(async () => {
			await run("INSERT INTO albums (title, slug) VALUES ('Wait', 'wait')");
			await gate;
			throw new Error('undo');
		});
		const outside = get<{ n: number }>(`SELECT COUNT(*) AS n FROM albums WHERE slug = 'wait'`);
		release();
		await expect(inside).rejects.toThrow('undo');
		expect((await outside)?.n).toBe(0);
	});

	test('placeholders', () => {
		expect(placeholders(3)).toBe('?, ?, ?');
		expect(placeholders(1)).toBe('?');
		// Postgres refuses `IN ()`; `IN (NULL)` matches nothing, as an empty list should.
		expect(placeholders(0)).toBe('NULL');
	});

	test('deleting an album removes its photos and sections', async () => {
		const album = await insert("INSERT INTO albums (title, slug) VALUES ('Gone', 'gone')");
		const section = await insert(
			'INSERT INTO sections (album_id, title) VALUES (?, ?)',
			album,
			'S'
		);
		await run(
			`INSERT INTO photos (album_id, key, ext, original_name, mime, section_id)
			 VALUES (?, 'gonegonegonegone', 'jpg', 'x.jpg', 'image/jpeg', ?)`,
			album,
			section
		);
		await run('DELETE FROM albums WHERE id = ?', album);
		expect(await get('SELECT 1 FROM photos WHERE album_id = ?', album)).toBeUndefined();
		expect(await get('SELECT 1 FROM sections WHERE album_id = ?', album)).toBeUndefined();
	});
});

describe('backups', () => {
	test('an export restores exactly, binary columns included', async () => {
		await run(
			`INSERT INTO passkeys (id, public_key, algorithm, name) VALUES ('key', ?, -7, 'Phone')`,
			Buffer.from([0, 1, 2, 250])
		);
		const album = await insert("INSERT INTO albums (title, slug) VALUES ('Kept', 'kept')");
		const before = encodeExport(await exportData());
		await run('DELETE FROM albums');
		await run('DELETE FROM passkeys');

		await importData(decodeExport(before));
		expect(await get('SELECT title FROM albums WHERE id = ?', album)).toEqual({ title: 'Kept' });
		const key = await get<{ public_key: Uint8Array }>(
			`SELECT public_key FROM passkeys WHERE id = 'key'`
		);
		expect([...key!.public_key]).toEqual([0, 1, 2, 250]);
		// Ids carry on from the highest restored one.
		const next = await insert("INSERT INTO albums (title, slug) VALUES ('Next', 'next')");
		expect(next).toBeGreaterThan(album);
	});

	test('are listed, and restore through the Backups page', async () => {
		await insert("INSERT INTO albums (title, slug) VALUES ('Before', 'before-backup')");
		const name = await writeBackup('manual');
		expect((await listBackups()).map((b) => b.name)).toContain(name);
		await run(`DELETE FROM albums WHERE slug = 'before-backup'`);
		expect(await restoreBackup(name)).toBeNull();
		expect(await get(`SELECT 1 AS ok FROM albums WHERE slug = 'before-backup'`)).toEqual({ ok: 1 });
		// The restore backed up what it replaced.
		expect((await listBackups()).some((b) => b.reason === 'restore')).toBe(true);
	});

	test('anything else is refused', async () => {
		await expect(saveUploadedBackup(Buffer.from('not a backup'))).rejects.toThrow(
			/isn’t a gallery backup/
		);
		expect(() => decodeExport(Buffer.from('nope'))).toThrow(/isn’t a gallery backup/);
	});
});

describe('moving from the SQLite version', () => {
	test('a SQLite database is upgraded and imported, keeping its ids', async () => {
		const file = legacyDatabase(path.join(paths.tmp, 'legacy.db'));
		await importSqliteDatabase(file);
		expect(
			await all<{ id: number; slug: string; show_on_home: number }>(
				'SELECT id, slug, show_on_home FROM albums ORDER BY id'
			)
		).toEqual([
			// Migration 19: an album listed on the galleries page moved to the homepage.
			{ id: 1, slug: 'listed', show_on_home: 1 },
			{ id: 2, slug: 'hidden', show_on_home: 0 }
		]);
		expect(await get('SELECT size FROM photos WHERE id = 1')).toEqual({ size: 3_000_000_000 });
		expect(await get('SELECT tag_id FROM photo_tags WHERE photo_id = 1')).toEqual({ tag_id: 1 });
		expect(await get('SELECT booking_id FROM invoice_bookings')).toEqual({ booking_id: 1 });
		expect(getSettings().siteTitle).toBe('Old Site');
		// New rows don't collide with imported ids.
		expect(await insert("INSERT INTO albums (title, slug) VALUES ('New', 'new')")).toBe(3);
	});

	test('a SQLite backup restores like any other', async () => {
		const file = legacyDatabase(path.join(paths.tmp, 'legacy-backup.db'));
		const name = await saveUploadedBackup(fs.readFileSync(file));
		expect(name).toMatch(/\.db$/);
		await run('DELETE FROM albums');
		expect(await restoreBackup(name)).toBeNull();
		expect((await get<{ n: number }>('SELECT COUNT(*) AS n FROM albums'))?.n).toBe(2);
	});

	test('gallery.db in DATA_DIR is imported on start, but only into an empty database', async () => {
		legacyDatabase(path.join(dataDir, 'gallery.db'));
		// This database already has data, so it's left alone.
		expect(await importLegacyDatabaseIfPresent()).toBe(false);

		await run(`TRUNCATE ${TABLES.join(', ')} RESTART IDENTITY CASCADE`);
		expect(await importLegacyDatabaseIfPresent()).toBe(true);
		expect((await get<{ n: number }>('SELECT COUNT(*) AS n FROM albums'))?.n).toBe(2);
		expect(await get(`SELECT 1 AS ok FROM settings WHERE key = 'imported-from-sqlite'`)).toEqual({
			ok: 1
		});
		// The file is left where it was.
		expect(fs.existsSync(path.join(dataDir, 'gallery.db'))).toBe(true);
		expect(await importLegacyDatabaseIfPresent()).toBe(false);
	});

	test('a database older than the SQLite baseline is refused', async () => {
		const file = path.join(paths.tmp, 'ancient.db');
		fs.rmSync(file, { force: true });
		const db = new DatabaseSync(file);
		db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
		db.exec('PRAGMA user_version = 5');
		db.close();
		await expect(importSqliteDatabase(file)).rejects.toThrow(/older than can be imported/);
	});
});
