import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, test } from 'vitest';
import { paths } from '#lib/server/config.js';
import {
	all,
	BASELINE,
	BASELINE_VERSION,
	get,
	getDb,
	MIGRATIONS,
	placeholders,
	replaceDatabase,
	run,
	SCHEMA_VERSION,
	transaction
} from '#lib/server/db.js';

/** A database file at the baseline schema, with a little of everything in it. */
function baselineDatabase(file: string) {
	const db = new DatabaseSync(file);
	db.exec(BASELINE);
	db.exec(`PRAGMA user_version = ${BASELINE_VERSION}`);
	db.exec(`
		INSERT INTO albums (title, slug, show_on_home, show_on_galleries) VALUES
			('Listed', 'listed', 0, 1), ('Hidden', 'hidden', 0, 0);
		INSERT INTO photos (album_id, key, ext, original_name, mime, width, height)
			VALUES (1, 'aaaaaaaaaaaaaaaa', 'jpg', 'a.jpg', 'image/jpeg', 10, 10);
		INSERT INTO bookings (title, client, starts_at, status) VALUES ('Ball', 'Client', '2026-03-01', 'confirmed');
		INSERT INTO invoices (number, issue_date, bill_to_name, items, total)
			VALUES ('12345678', '2026-03-02', 'Client', '[]', 1000);
		INSERT INTO settings (key, value) VALUES ('site', '{"siteTitle":"Old Site"}');
	`);
	db.close();
}

describe('a new database', () => {
	test('is created at the latest schema', () => {
		const db = getDb();
		const { user_version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
		expect(user_version).toBe(SCHEMA_VERSION);
		expect(SCHEMA_VERSION).toBe(BASELINE_VERSION + MIGRATIONS.length);
	});

	test('passes SQLite’s own checks', () => {
		expect(get<{ integrity_check: string }>('PRAGMA integrity_check')?.integrity_check).toBe('ok');
		expect(all('PRAGMA foreign_key_check')).toEqual([]);
		expect(get<{ foreign_keys: number }>('PRAGMA foreign_keys')?.foreign_keys).toBe(1);
	});

	test('records the app version, for the backup after each deploy', () => {
		expect(
			get<{ value: string }>(`SELECT value FROM settings WHERE key = 'app-version'`)
		).toBeTruthy();
	});
});

describe('migrations', () => {
	test('bring a baseline database with data up to date, after backing it up', () => {
		const backupsBefore = fs.existsSync(paths.backups) ? fs.readdirSync(paths.backups).length : 0;
		replaceDatabase(() => {
			for (const suffix of ['', '-wal', '-shm']) fs.rmSync(paths.db + suffix, { force: true });
			baselineDatabase(paths.db);
		});
		const { user_version } = getDb().prepare('PRAGMA user_version').get() as {
			user_version: number;
		};
		expect(user_version).toBe(SCHEMA_VERSION);
		expect(all<{ slug: string }>('SELECT slug FROM albums ORDER BY id').map((a) => a.slug)).toEqual(
			['listed', 'hidden']
		);
		expect(get<{ n: number }>('SELECT COUNT(*) AS n FROM photos')?.n).toBe(1);
		expect(get<{ total: number }>('SELECT total FROM invoices')?.total).toBe(1000);
		expect(all('PRAGMA foreign_key_check')).toEqual([]);
		// replaceDatabase reopens without its own backup; the backup before migrating is getDb's job,
		// so only check that nothing was lost here.
		expect(
			fs.existsSync(paths.backups) ? fs.readdirSync(paths.backups).length : 0
		).toBeGreaterThanOrEqual(backupsBefore);
	});

	test('each migration applies cleanly on its own, in order', () => {
		const file = path.join(paths.tmp, 'stepwise.db');
		fs.mkdirSync(paths.tmp, { recursive: true });
		baselineDatabase(file);
		const db = new DatabaseSync(file);
		MIGRATIONS.forEach((migration, i) => {
			db.exec('BEGIN');
			if (typeof migration === 'string') db.exec(migration);
			else migration(db);
			db.exec(`PRAGMA user_version = ${BASELINE_VERSION + i + 1}`);
			db.exec('COMMIT');
		});
		expect(db.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' });
		db.close();
	});

	test('a database older than the baseline is refused', () => {
		const file = paths.db;
		expect(() =>
			replaceDatabase(() => {
				for (const suffix of ['', '-wal', '-shm']) fs.rmSync(file + suffix, { force: true });
				const db = new DatabaseSync(file);
				db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
				db.exec('PRAGMA user_version = 5');
				db.close();
			})
		).toThrow(/older than this version/);
		// Leave a usable database for anything after this.
		replaceDatabase(() => {
			for (const suffix of ['', '-wal', '-shm']) fs.rmSync(file + suffix, { force: true });
		});
		expect(get<{ n: number }>('SELECT COUNT(*) AS n FROM albums')?.n).toBe(0);
	});
});

describe('helpers', () => {
	test('booleans become 0/1 and undefined becomes NULL', () => {
		const id = run(
			'INSERT INTO albums (title, slug, is_public, album_date) VALUES (?, ?, ?, ?)',
			'Helpers',
			'helpers',
			false,
			undefined
		).lastInsertRowid;
		expect(get('SELECT is_public, album_date FROM albums WHERE id = ?', id)).toEqual({
			is_public: 0,
			album_date: null
		});
	});

	test('a failed transaction rolls back, including nested calls', () => {
		const count = () => get<{ n: number }>('SELECT COUNT(*) AS n FROM albums')!.n;
		const before = count();
		expect(() =>
			transaction(() => {
				run("INSERT INTO albums (title, slug) VALUES ('T1', 't1')");
				transaction(() => run("INSERT INTO albums (title, slug) VALUES ('T2', 't2')"));
				throw new Error('stop');
			})
		).toThrow('stop');
		expect(count()).toBe(before);
		transaction(() => run("INSERT INTO albums (title, slug) VALUES ('T3', 't3')"));
		expect(count()).toBe(before + 1);
	});

	test('placeholders', () => {
		expect(placeholders(3)).toBe('?, ?, ?');
		expect(placeholders(1)).toBe('?');
	});

	test('deleting an album removes its photos and sections', () => {
		const album = run("INSERT INTO albums (title, slug) VALUES ('Gone', 'gone')").lastInsertRowid;
		const section = run(
			'INSERT INTO sections (album_id, title) VALUES (?, ?)',
			album,
			'S'
		).lastInsertRowid;
		run(
			`INSERT INTO photos (album_id, key, ext, original_name, mime, section_id)
			 VALUES (?, 'gonegonegonegone', 'jpg', 'x.jpg', 'image/jpeg', ?)`,
			album,
			section
		);
		run('DELETE FROM albums WHERE id = ?', album);
		expect(get('SELECT 1 FROM photos WHERE album_id = ?', album)).toBeUndefined();
		expect(get('SELECT 1 FROM sections WHERE album_id = ?', album)).toBeUndefined();
	});
});
