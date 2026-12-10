/**
 * The SQLite schema the app used before it moved to Postgres, kept so a SQLite database or backup
 * from that time can be brought up to its last version (28) and imported (legacy/import.ts).
 * Nothing here changes any more.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { dataDir } from '../config.js';

/** SQL, or a function for migrations that convert data. Each runs inside its own transaction. */
type Migration = string | ((db: DatabaseSync) => void);

/**
 * The schema after the first 18 migrations, which have been folded into it.  One older than this must first be opened by a build from before the fold (commit ff17783),
 * which brings it up to version 18. Exported (with MIGRATIONS) for the migration tests.
 */
export const BASELINE_VERSION = 18;

export const BASELINE = `
	CREATE TABLE settings (
		key TEXT PRIMARY KEY,
		value TEXT NOT NULL
	);

	CREATE TABLE albums (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		title TEXT NOT NULL,
		slug TEXT NOT NULL UNIQUE,
		description TEXT NOT NULL DEFAULT '',
		album_date TEXT,
		is_public INTEGER NOT NULL DEFAULT 1,
		show_on_home INTEGER NOT NULL DEFAULT 0,
		show_on_galleries INTEGER NOT NULL DEFAULT 1,
		is_featured INTEGER NOT NULL DEFAULT 0,
		password_hash TEXT,
		expires_at TEXT,
		layout TEXT NOT NULL DEFAULT 'grid',
		sort_order TEXT NOT NULL DEFAULT 'oldest',
		cover_photo_id INTEGER,
		background_photo_id INTEGER,
		views INTEGER NOT NULL DEFAULT 0,
		photo_downloads INTEGER NOT NULL DEFAULT 0,
		album_downloads INTEGER NOT NULL DEFAULT 0,
		created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
		updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
		-- NULL follows the site's theme.
		theme TEXT,
		-- Whether the album page opens with its sections collapsed to a few small previews.
		sections_collapsed INTEGER NOT NULL DEFAULT 0
	);

	-- Named, ordered parts of an album (e.g. “Day 1 — Film”). A photo is in at most one; deleting a
	-- section leaves its photos in the album without one (sections.ts).
	CREATE TABLE sections (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		album_id INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
		title TEXT NOT NULL,
		description TEXT NOT NULL DEFAULT '',
		position INTEGER NOT NULL DEFAULT 0,
		created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
	);
	CREATE INDEX sections_album ON sections(album_id, position);

	-- Photos and videos (kind), with a video's poster frame as its thumbnail.
	CREATE TABLE photos (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		album_id INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
		key TEXT NOT NULL UNIQUE,
		ext TEXT NOT NULL,
		original_name TEXT NOT NULL,
		mime TEXT NOT NULL,
		size INTEGER NOT NULL DEFAULT 0,
		width INTEGER NOT NULL DEFAULT 0,
		height INTEGER NOT NULL DEFAULT 0,
		taken_at TEXT,
		downloads INTEGER NOT NULL DEFAULT 0,
		version INTEGER NOT NULL DEFAULT 1,
		created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
		kind TEXT NOT NULL DEFAULT 'photo',
		duration REAL,
		-- Whether a video has a smaller copy for playing in the browser: NULL not yet decided, 0 plays
		-- the original, 1 has one (video-preview.ts).
		preview INTEGER,
		section_id INTEGER REFERENCES sections(id) ON DELETE SET NULL
	);
	-- Album pages and covers read photos in capture order, which this index returns already sorted.
	CREATE INDEX photos_album_chrono ON photos(album_id, COALESCE(taken_at, created_at));
	CREATE INDEX photos_section ON photos(section_id);

	CREATE TABLE tags (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		album_id INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
		name TEXT NOT NULL,
		UNIQUE(album_id, name)
	);

	CREATE TABLE photo_tags (
		photo_id INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
		tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
		PRIMARY KEY (photo_id, tag_id)
	);
	CREATE INDEX photo_tags_tag ON photo_tags(tag_id);

	-- Per-day gallery activity for the analytics charts (albums only keep running totals).
	CREATE TABLE album_daily_stats (
		album_id INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
		day TEXT NOT NULL,
		views INTEGER NOT NULL DEFAULT 0,
		photo_downloads INTEGER NOT NULL DEFAULT 0,
		album_downloads INTEGER NOT NULL DEFAULT 0,
		PRIMARY KEY (album_id, day)
	);
	CREATE INDEX album_daily_stats_day ON album_daily_stats(day);

	CREATE TABLE billing_addresses (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		label TEXT NOT NULL,
		organisation TEXT NOT NULL,
		address TEXT NOT NULL DEFAULT '',
		position INTEGER NOT NULL DEFAULT 0,
		created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
	);

	-- Photography jobs ("bookings" in code; "jobs" is already used for background maintenance tasks).
	-- They hold no money: that comes from their invoices. "shot" is no longer used.
	CREATE TABLE bookings (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		title TEXT NOT NULL,
		client TEXT NOT NULL DEFAULT '',
		billing_address_id INTEGER REFERENCES billing_addresses(id) ON DELETE SET NULL,
		location TEXT NOT NULL DEFAULT '',
		starts_at TEXT,
		status TEXT NOT NULL DEFAULT 'confirmed',
		shot INTEGER NOT NULL DEFAULT 0,
		delivered INTEGER NOT NULL DEFAULT 0,
		notes TEXT NOT NULL DEFAULT '',
		created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
		updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
		-- A naive local YYYY-MM-DDTHH:mm, the day after the start for overnight jobs.
		ends_at TEXT
	);
	CREATE INDEX bookings_starts ON bookings(starts_at);

	CREATE TABLE booking_albums (
		booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
		album_id INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
		PRIMARY KEY (booking_id, album_id)
	);
	CREATE INDEX booking_albums_album ON booking_albums(album_id);

	CREATE TABLE invoices (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		number TEXT NOT NULL DEFAULT '',
		billing_address_id INTEGER REFERENCES billing_addresses(id) ON DELETE SET NULL,
		issue_date TEXT NOT NULL,
		due_date TEXT,
		bill_to_name TEXT NOT NULL DEFAULT '',
		bill_to_address TEXT NOT NULL DEFAULT '',
		sender TEXT NOT NULL DEFAULT '{}',
		payment_details TEXT NOT NULL DEFAULT '',
		notes TEXT NOT NULL DEFAULT '',
		items TEXT NOT NULL DEFAULT '[]',
		total INTEGER NOT NULL DEFAULT 0,
		style TEXT NOT NULL DEFAULT 'light',
		paid_at TEXT,
		draft INTEGER NOT NULL DEFAULT 0,
		imported INTEGER NOT NULL DEFAULT 0,
		created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
		updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
	);
	-- Imported records may share or lack a number, so only real invoices must be unique.
	CREATE UNIQUE INDEX invoices_number ON invoices(number) WHERE imported = 0;

	-- An invoice can cover several jobs and a job can have several invoices.
	CREATE TABLE invoice_bookings (
		invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
		booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
		PRIMARY KEY (invoice_id, booking_id)
	);
	CREATE INDEX invoice_bookings_booking ON invoice_bookings(booking_id);

	-- Tokens that let apps use the API. Only a hash is kept. scope is 'full' (Lightroom: anything the
	-- admin can) or 'widget' (only read the summary that Home Screen widgets show, /api/widget).
	CREATE TABLE api_tokens (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		name TEXT NOT NULL,
		token_hash TEXT NOT NULL UNIQUE,
		created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
		last_used_at TEXT,
		scope TEXT NOT NULL DEFAULT 'full'
	);

	-- Browsers (usually the admin's phone, installed to the home screen) that get push
	-- notifications. The endpoint is the push service's URL for that browser (push.ts).
	CREATE TABLE push_subscriptions (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		endpoint TEXT NOT NULL UNIQUE,
		p256dh TEXT NOT NULL,
		auth TEXT NOT NULL,
		name TEXT NOT NULL,
		subject TEXT NOT NULL,
		created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
	);
`;

/** Changes since the baseline, in order: entry i takes the schema to BASELINE_VERSION + i + 1. */
export const MIGRATIONS: Migration[] = [
	// 19: the /galleries page is gone, so an album listed there now shows on the homepage, and the
	// featured album moves from a per-album flag to the site settings (`featuredAlbumId`).
	(db) => {
		const featured = db
			.prepare('SELECT id FROM albums WHERE is_featured = 1 ORDER BY updated_at DESC LIMIT 1')
			.get() as { id: number } | undefined;
		const row = db.prepare(`SELECT value FROM settings WHERE key = 'site'`).get() as
			{ value: string } | undefined;
		let site: Record<string, unknown> = {};
		try {
			site = row ? JSON.parse(row.value) : {};
		} catch {
			site = {};
		}
		site.featuredAlbumId = featured?.id ?? null;
		if (site.defaultShowOnGalleries) site.defaultShowOnHome = true;
		delete site.defaultShowOnGalleries;
		db.prepare(
			`INSERT INTO settings (key, value) VALUES ('site', ?)
			 ON CONFLICT(key) DO UPDATE SET value = excluded.value`
		).run(JSON.stringify(site));
		db.exec(`
			UPDATE albums SET show_on_home = 1 WHERE show_on_galleries = 1;
			ALTER TABLE albums DROP COLUMN show_on_galleries;
			ALTER TABLE albums DROP COLUMN is_featured;
		`);
	},
	// 20: a photo's caption from its metadata (its alt text), and a tiny blurred copy shown while
	// the thumbnail loads (placeholders.ts), filled in for existing photos in the background.
	`ALTER TABLE photos ADD COLUMN caption TEXT;
	 ALTER TABLE photos ADD COLUMN placeholder TEXT;`,
	// 21: enquiries sent from the homepage form (enquiries.ts). One can become a tentative job.
	`CREATE TABLE enquiries (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		name TEXT NOT NULL,
		email TEXT NOT NULL,
		phone TEXT NOT NULL DEFAULT '',
		-- The date they asked about, YYYY-MM-DD, if any.
		event_date TEXT,
		location TEXT NOT NULL DEFAULT '',
		message TEXT NOT NULL,
		created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
		read_at TEXT,
		archived INTEGER NOT NULL DEFAULT 0,
		booking_id INTEGER REFERENCES bookings(id) ON DELETE SET NULL
	);
	CREATE INDEX enquiries_created ON enquiries(created_at);`,
	// 22: passkeys for signing in to the admin area (passkeys.ts), alongside the password.
	`CREATE TABLE passkeys (
		-- The credential id, base64url.
		id TEXT PRIMARY KEY,
		-- The public key as DER SubjectPublicKeyInfo, and its COSE algorithm (-7 ES256, -257 RS256, -8 EdDSA).
		public_key BLOB NOT NULL,
		algorithm INTEGER NOT NULL,
		sign_count INTEGER NOT NULL DEFAULT 0,
		name TEXT NOT NULL,
		transports TEXT NOT NULL DEFAULT '',
		created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
		last_used_at TEXT
	);`,
	// 23: an optional discount on an invoice, as JSON ({ kind: 'percent' | 'amount', value }).
	// `total` already has it taken off.
	`ALTER TABLE invoices ADD COLUMN discount TEXT;`,
	// 24: what the Lightroom plugin rendered a photo from (its develop and export settings, hashed),
	// so a republish that only changes metadata can skip rendering and uploading it.
	`ALTER TABLE photos ADD COLUMN render_fingerprint TEXT;`,
	// 25: themes become light-and-dark pairs kept in the database (themes.ts), with fonts that can be
	// uploaded (fonts.ts). See `pairThemes` below.
	pairThemes,
	// 26: an album's own spacing between photos, in pixels. NULL follows the site's Spacing setting.
	`ALTER TABLE albums ADD COLUMN photo_gap INTEGER;`,
	// 27: photo spacing became one site-wide setting (Appearance → Space between photos), so the
	// per-album column from 26 goes.
	`ALTER TABLE albums DROP COLUMN photo_gap;`,
	// 28: more analytics (analytics.ts). When an album was first published (public with photos),
	// first viewed and first downloaded; how often each photo is opened in the viewer; visits that
	// downloaded something; and where visits come from and on what device, for albums and the
	// homepage (album_id 0). Existing albums are filled in from their daily stats, to the day.
	`ALTER TABLE albums ADD COLUMN published_at TEXT;
	 ALTER TABLE albums ADD COLUMN first_viewed_at TEXT;
	 ALTER TABLE albums ADD COLUMN first_download_at TEXT;
	 ALTER TABLE photos ADD COLUMN opens INTEGER NOT NULL DEFAULT 0;
	 ALTER TABLE album_daily_stats ADD COLUMN downloaders INTEGER NOT NULL DEFAULT 0;
	 CREATE TABLE traffic_daily (
		-- 0 is the homepage. Rows for a deleted album are removed with it (clearTraffic).
		album_id INTEGER NOT NULL,
		day TEXT NOT NULL,
		-- 'source' (instagram, whatsapp, search, …) or 'device' (phone, tablet, computer).
		dimension TEXT NOT NULL,
		value TEXT NOT NULL,
		views INTEGER NOT NULL DEFAULT 0,
		PRIMARY KEY (album_id, day, dimension, value)
	 );
	 CREATE INDEX traffic_daily_day ON traffic_daily(day);
	 UPDATE albums SET published_at = created_at
		WHERE is_public = 1 AND EXISTS (SELECT 1 FROM photos p WHERE p.album_id = albums.id);
	 UPDATE albums SET first_viewed_at = (
		SELECT MIN(day) FROM album_daily_stats s WHERE s.album_id = albums.id AND s.views > 0);
	 UPDATE albums SET first_download_at = (
		SELECT MIN(day) FROM album_daily_stats s
		WHERE s.album_id = albums.id AND s.photo_downloads + s.album_downloads > 0);`
];

/**
 * Migration 25. Themes used to be one-scheme JSON files: built-in `light`, `dark` and `green`, plus
 * uploads in DATA_DIR/themes. Now each theme has both variants and the site, the admin and each
 * album choose a theme and a scheme (system, light or dark).
 *
 * Uploaded files are copied into the `themes` table as they are (themes.ts still reads the old
 * format), and every stored theme choice becomes a theme and a scheme: `light` and `dark` are now
 * the two sides of `paper`, and `green` is the dark side of the new `green`.
 */
function pairThemes(db: DatabaseSync) {
	db.exec(`
		CREATE TABLE themes (
			id TEXT PRIMARY KEY,
			-- The theme file's JSON (src/lib/themes/README.md).
			data TEXT NOT NULL,
			created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
			updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
		);
		-- Typefaces uploaded under Settings → Appearance; the bundled ones aren't stored.
		CREATE TABLE fonts (
			id TEXT PRIMARY KEY,
			family TEXT NOT NULL,
			-- 'serif' or 'sans', for the fallback fonts.
			category TEXT NOT NULL,
			created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
		);
		CREATE TABLE font_files (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			font_id TEXT NOT NULL REFERENCES fonts(id) ON DELETE CASCADE,
			-- A variable font covers a range of weights; a static one has min = max.
			weight_min INTEGER NOT NULL,
			weight_max INTEGER NOT NULL,
			style TEXT NOT NULL,
			-- 'woff2', 'woff', 'truetype' or 'opentype'.
			format TEXT NOT NULL,
			data BLOB NOT NULL
		);
		CREATE INDEX font_files_font ON font_files(font_id);
		-- NULL follows the site's scheme.
		ALTER TABLE albums ADD COLUMN scheme TEXT;
	`);

	// Uploaded theme files, and the scheme each was drawn in.
	const uploaded = new Map<string, 'light' | 'dark'>();
	const dir = path.join(dataDir, 'themes');
	let names: string[] = [];
	try {
		names = fs.readdirSync(dir).filter((name) => name.endsWith('.json'));
	} catch {
		names = [];
	}
	const insert = db.prepare('INSERT OR REPLACE INTO themes (id, data) VALUES (?, ?)');
	for (const name of names) {
		const id = name.slice(0, -5).toLowerCase();
		if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(id)) continue;
		try {
			const text = fs.readFileSync(path.join(dir, name), 'utf8');
			const parsed = JSON.parse(text) as { scheme?: unknown };
			insert.run(id, text);
			uploaded.set(id, parsed.scheme === 'dark' ? 'dark' : 'light');
		} catch {
			// An unreadable file was already being ignored.
		}
	}

	/** An old theme id as a new theme and scheme, or null when it should follow the site. */
	const convert = (id: unknown): { theme: string; scheme: 'light' | 'dark' } | null => {
		if (typeof id !== 'string' || !id) return null;
		const scheme = uploaded.get(id);
		if (scheme) return { theme: id, scheme };
		if (id === 'light') return { theme: 'paper', scheme: 'light' };
		if (id === 'dark') return { theme: 'paper', scheme: 'dark' };
		if (id === 'green') return { theme: 'green', scheme: 'dark' };
		return null;
	};

	const row = db.prepare(`SELECT value FROM settings WHERE key = 'site'`).get() as
		{ value: string } | undefined;
	if (row) {
		const site = JSON.parse(row.value) as Record<string, unknown>;
		const theme = convert(site.theme) ?? { theme: 'paper', scheme: 'light' };
		site.theme = theme.theme;
		site.scheme = theme.scheme;
		const albums = convert(site.defaultAlbumTheme);
		site.defaultAlbumTheme = albums?.theme ?? '';
		site.defaultAlbumScheme = albums?.scheme ?? '';
		db.prepare(`UPDATE settings SET value = ? WHERE key = 'site'`).run(JSON.stringify(site));
	}

	const albums = db.prepare('SELECT id, theme FROM albums WHERE theme IS NOT NULL').all() as {
		id: number;
		theme: string;
	}[];
	const setAlbum = db.prepare('UPDATE albums SET theme = ?, scheme = ? WHERE id = ?');
	for (const album of albums) {
		const theme = convert(album.theme);
		setAlbum.run(theme?.theme ?? null, theme?.scheme ?? null, album.id);
	}

	// Invoices always use a theme's light side now, so only the id changes.
	const invoiceStyle = (id: string) => convert(id)?.theme ?? 'paper';
	for (const style of ['light', 'dark', 'green']) {
		if (!uploaded.has(style)) {
			db.prepare('UPDATE invoices SET style = ? WHERE style = ?').run(invoiceStyle(style), style);
		}
	}
	const invoicing = db.prepare(`SELECT value FROM settings WHERE key = 'invoicing'`).get() as
		{ value: string } | undefined;
	if (invoicing) {
		const value = JSON.parse(invoicing.value) as Record<string, unknown>;
		if (typeof value.style === 'string') value.style = invoiceStyle(value.style);
		db.prepare(`UPDATE settings SET value = ? WHERE key = 'invoicing'`).run(JSON.stringify(value));
	}
}

/** The last SQLite schema version: what an import expects after upgrading. */
export const SQLITE_SCHEMA_VERSION = BASELINE_VERSION + MIGRATIONS.length;

/** Brings an open SQLite database up to SQLITE_SCHEMA_VERSION, each step in its own transaction. */
export function upgradeSqlite(db: DatabaseSync) {
	const row = db.prepare('PRAGMA user_version').get() as { user_version: number };
	const current = row.user_version;
	if (current < BASELINE_VERSION) {
		throw new Error(
			`That database is at schema version ${current}, older than can be imported. Open it with a release from before the move to Postgres first.`
		);
	}
	if (current > SQLITE_SCHEMA_VERSION) {
		throw new Error(
			'That database is from a newer version of the SQLite app than can be imported.'
		);
	}
	for (let version = current; version < SQLITE_SCHEMA_VERSION; version++) {
		const migration = MIGRATIONS[version - BASELINE_VERSION];
		db.exec('BEGIN');
		try {
			if (typeof migration === 'string') db.exec(migration);
			else migration(db);
			db.exec(`PRAGMA user_version = ${version + 1}`);
			db.exec('COMMIT');
		} catch (error) {
			db.exec('ROLLBACK');
			throw error;
		}
	}
}
