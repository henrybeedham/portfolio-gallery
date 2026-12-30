/**
 * The database schema, in Drizzle's terms. It's the source of truth for the migrations in
 * `drizzle/` (`bun run db:generate` writes a new one after a change here) and for the `orm` query
 * builder in db.ts. Most of the app still queries with SQL through db.ts's helpers.
 *
 * Conventions carried over from the SQLite schema, which the code relies on:
 *  - flags are integers, 0 or 1 (`run` turns booleans into them);
 *  - times are ISO strings in UTC (`iso_now()`, defined in the first migration), days are
 *    YYYY-MM-DD and job times naive local YYYY-MM-DDTHH:mm;
 *  - JSON is stored as text and parsed by the module that owns it.
 */
import { sql } from 'drizzle-orm';
import {
	bigint,
	customType,
	doublePrecision,
	index,
	integer,
	pgTable,
	primaryKey,
	text,
	uniqueIndex
} from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
	dataType: () => 'bytea'
});

/** A creation or update time, filled in by the database. */
const now = () =>
	text()
		.notNull()
		.default(sql`iso_now()`);

/** An identity primary key. By default, so a restore or import can keep the ids it had. */
const id = () => integer().primaryKey().generatedByDefaultAsIdentity();

/** A flag, stored as 0 or 1. */
const flag = (value: 0 | 1) => integer().notNull().default(value);

export const settings = pgTable('settings', {
	key: text().primaryKey(),
	value: text().notNull()
});

export const albums = pgTable('albums', {
	id: id(),
	title: text().notNull(),
	slug: text().notNull().unique(),
	description: text().notNull().default(''),
	album_date: text(),
	is_public: flag(1),
	show_on_home: flag(0),
	password_hash: text(),
	expires_at: text(),
	layout: text().notNull().default('grid'),
	sort_order: text().notNull().default('oldest'),
	cover_photo_id: integer(),
	background_photo_id: integer(),
	views: integer().notNull().default(0),
	photo_downloads: integer().notNull().default(0),
	album_downloads: integer().notNull().default(0),
	created_at: now(),
	updated_at: now(),
	/** NULL follows the site's theme and scheme. */
	theme: text(),
	scheme: text(),
	/** Whether the album page opens with its sections collapsed to a few small previews. */
	sections_collapsed: flag(0),
	published_at: text(),
	first_viewed_at: text(),
	first_download_at: text()
});

/** Named, ordered parts of an album. A photo is in at most one. */
export const sections = pgTable(
	'sections',
	{
		id: id(),
		album_id: integer()
			.notNull()
			.references(() => albums.id, { onDelete: 'cascade' }),
		title: text().notNull(),
		description: text().notNull().default(''),
		position: integer().notNull().default(0),
		created_at: now()
	},
	(t) => [index('sections_album').on(t.album_id, t.position)]
);

/** Photos and videos (kind), with a video's poster frame as its thumbnail. */
export const photos = pgTable(
	'photos',
	{
		id: id(),
		album_id: integer()
			.notNull()
			.references(() => albums.id, { onDelete: 'cascade' }),
		key: text().notNull().unique(),
		ext: text().notNull(),
		original_name: text().notNull(),
		mime: text().notNull(),
		size: bigint({ mode: 'number' }).notNull().default(0),
		width: integer().notNull().default(0),
		height: integer().notNull().default(0),
		taken_at: text(),
		downloads: integer().notNull().default(0),
		version: integer().notNull().default(1),
		created_at: now(),
		kind: text().notNull().default('photo'),
		duration: doublePrecision(),
		/** For videos: NULL not yet decided, 0 plays the original, 1 has a smaller copy. */
		preview: integer(),
		section_id: integer().references(() => sections.id, { onDelete: 'set null' }),
		caption: text(),
		placeholder: text(),
		render_fingerprint: text(),
		opens: integer().notNull().default(0)
	},
	(t) => [
		// Album pages and covers read photos in capture order.
		index('photos_album_chrono').on(t.album_id, sql`COALESCE(${t.taken_at}, ${t.created_at})`),
		index('photos_section').on(t.section_id)
	]
);

export const tags = pgTable(
	'tags',
	{
		id: id(),
		album_id: integer()
			.notNull()
			.references(() => albums.id, { onDelete: 'cascade' }),
		name: text().notNull()
	},
	(t) => [uniqueIndex('tags_album_name').on(t.album_id, t.name)]
);

export const photoTags = pgTable(
	'photo_tags',
	{
		photo_id: integer()
			.notNull()
			.references(() => photos.id, { onDelete: 'cascade' }),
		tag_id: integer()
			.notNull()
			.references(() => tags.id, { onDelete: 'cascade' })
	},
	(t) => [primaryKey({ columns: [t.photo_id, t.tag_id] }), index('photo_tags_tag').on(t.tag_id)]
);

/** Per-day gallery activity for the analytics charts. */
export const albumDailyStats = pgTable(
	'album_daily_stats',
	{
		album_id: integer()
			.notNull()
			.references(() => albums.id, { onDelete: 'cascade' }),
		day: text().notNull(),
		views: integer().notNull().default(0),
		photo_downloads: integer().notNull().default(0),
		album_downloads: integer().notNull().default(0),
		downloaders: integer().notNull().default(0)
	},
	(t) => [primaryKey({ columns: [t.album_id, t.day] }), index('album_daily_stats_day').on(t.day)]
);

/** Where visits came from and on what device, per album (0 is the homepage) and day. */
export const trafficDaily = pgTable(
	'traffic_daily',
	{
		album_id: integer().notNull(),
		day: text().notNull(),
		/** 'source' or 'device'. */
		dimension: text().notNull(),
		value: text().notNull(),
		views: integer().notNull().default(0)
	},
	(t) => [
		primaryKey({ columns: [t.album_id, t.day, t.dimension, t.value] }),
		index('traffic_daily_day').on(t.day)
	]
);

export const billingAddresses = pgTable('billing_addresses', {
	id: id(),
	label: text().notNull(),
	organisation: text().notNull(),
	address: text().notNull().default(''),
	position: integer().notNull().default(0),
	created_at: now()
});

/** Photography jobs ("bookings" in code; "jobs" are background maintenance tasks). */
export const bookings = pgTable(
	'bookings',
	{
		id: id(),
		title: text().notNull(),
		client: text().notNull().default(''),
		billing_address_id: integer().references(() => billingAddresses.id, {
			onDelete: 'set null'
		}),
		location: text().notNull().default(''),
		starts_at: text(),
		status: text().notNull().default('confirmed'),
		/** No longer used. */
		shot: flag(0),
		delivered: flag(0),
		notes: text().notNull().default(''),
		created_at: now(),
		updated_at: now(),
		ends_at: text()
	},
	(t) => [index('bookings_starts').on(t.starts_at)]
);

export const bookingAlbums = pgTable(
	'booking_albums',
	{
		booking_id: integer()
			.notNull()
			.references(() => bookings.id, { onDelete: 'cascade' }),
		album_id: integer()
			.notNull()
			.references(() => albums.id, { onDelete: 'cascade' })
	},
	(t) => [
		primaryKey({ columns: [t.booking_id, t.album_id] }),
		index('booking_albums_album').on(t.album_id)
	]
);

export const invoices = pgTable(
	'invoices',
	{
		id: id(),
		number: text().notNull().default(''),
		billing_address_id: integer().references(() => billingAddresses.id, {
			onDelete: 'set null'
		}),
		issue_date: text().notNull(),
		due_date: text(),
		bill_to_name: text().notNull().default(''),
		bill_to_address: text().notNull().default(''),
		sender: text().notNull().default('{}'),
		payment_details: text().notNull().default(''),
		notes: text().notNull().default(''),
		items: text().notNull().default('[]'),
		total: integer().notNull().default(0),
		style: text().notNull().default('paper'),
		paid_at: text(),
		/** What's been paid so far, in pence; the invoice is paid once this reaches `total`. */
		paid_amount: integer().notNull().default(0),
		draft: flag(0),
		imported: flag(0),
		created_at: now(),
		updated_at: now(),
		/** JSON: { kind: 'percent' | 'amount', value }. `total` already has it taken off. */
		discount: text()
	},
	// Imported records may share or lack a number, so only real invoices must be unique.
	(t) => [
		uniqueIndex('invoices_number')
			.on(t.number)
			.where(sql`imported = 0`)
	]
);

export const invoiceBookings = pgTable(
	'invoice_bookings',
	{
		invoice_id: integer()
			.notNull()
			.references(() => invoices.id, { onDelete: 'cascade' }),
		booking_id: integer()
			.notNull()
			.references(() => bookings.id, { onDelete: 'cascade' })
	},
	(t) => [
		primaryKey({ columns: [t.invoice_id, t.booking_id] }),
		index('invoice_bookings_booking').on(t.booking_id)
	]
);

/** Tokens that let apps use the API. Only a hash is kept. */
export const apiTokens = pgTable('api_tokens', {
	id: id(),
	name: text().notNull(),
	token_hash: text().notNull().unique(),
	created_at: now(),
	last_used_at: text(),
	/** 'full', 'mcp' or 'widget'. */
	scope: text().notNull().default('full')
});

/** Browsers that get push notifications (push.ts). */
export const pushSubscriptions = pgTable('push_subscriptions', {
	id: id(),
	endpoint: text().notNull().unique(),
	p256dh: text().notNull(),
	auth: text().notNull(),
	name: text().notNull(),
	subject: text().notNull(),
	created_at: now()
});

/** Enquiries sent from the homepage form. One can become a tentative job. */
export const enquiries = pgTable(
	'enquiries',
	{
		id: id(),
		name: text().notNull(),
		email: text().notNull(),
		phone: text().notNull().default(''),
		event_date: text(),
		location: text().notNull().default(''),
		message: text().notNull(),
		created_at: now(),
		read_at: text(),
		archived: flag(0),
		booking_id: integer().references(() => bookings.id, { onDelete: 'set null' })
	},
	(t) => [index('enquiries_created').on(t.created_at)]
);

/** Businesses and events that might want a photographer (leads.ts). One can become a job. */
export const leads = pgTable(
	'leads',
	{
		id: id(),
		/** 'business' or 'event'. */
		kind: text().notNull(),
		name: text().notNull(),
		category: text().notNull().default(''),
		location: text().notNull().default(''),
		website: text().notNull().default(''),
		contact_name: text().notNull().default(''),
		email: text().notNull().default(''),
		phone: text().notNull().default(''),
		event_date: text(),
		/** 1 to 5. */
		fit: integer(),
		fit_reason: text().notNull().default(''),
		research: text().notNull().default(''),
		/** JSON list of web addresses. */
		sources: text().notNull().default('[]'),
		subject: text().notNull().default(''),
		draft: text().notNull().default(''),
		draft_edited: flag(0),
		notes: text().notNull().default(''),
		/** 'new', 'contacted', 'replied', 'won' or 'passed'. */
		status: text().notNull().default('new'),
		contacted_on: text(),
		follow_up_on: text(),
		reminded_at: text(),
		booking_id: integer().references(() => bookings.id, { onDelete: 'set null' }),
		created_at: now(),
		updated_at: now()
	},
	(t) => [index('leads_follow_up').on(t.status, t.follow_up_on)]
);

/** Passkeys for signing in to the admin area (passkeys.ts). */
export const passkeys = pgTable('passkeys', {
	/** The credential id, base64url. */
	id: text().primaryKey(),
	/** DER SubjectPublicKeyInfo. */
	public_key: bytea().notNull(),
	/** COSE: -7 ES256, -257 RS256, -8 EdDSA. */
	algorithm: integer().notNull(),
	sign_count: bigint({ mode: 'number' }).notNull().default(0),
	name: text().notNull(),
	transports: text().notNull().default(''),
	created_at: now(),
	last_used_at: text()
});

/** Themes made in the editor or imported (the theme file's JSON). */
export const themes = pgTable('themes', {
	id: text().primaryKey(),
	data: text().notNull(),
	created_at: now(),
	updated_at: now()
});

/** Typefaces uploaded under Appearance; the bundled ones aren't stored. */
export const fonts = pgTable('fonts', {
	id: text().primaryKey(),
	family: text().notNull(),
	/** 'serif' or 'sans'. */
	category: text().notNull(),
	created_at: now()
});

export const fontFiles = pgTable(
	'font_files',
	{
		id: id(),
		font_id: text()
			.notNull()
			.references(() => fonts.id, { onDelete: 'cascade' }),
		weight_min: integer().notNull(),
		weight_max: integer().notNull(),
		style: text().notNull(),
		/** 'woff2', 'woff', 'truetype' or 'opentype'. */
		format: text().notNull(),
		data: bytea().notNull()
	},
	(t) => [index('font_files_font').on(t.font_id)]
);

/**
 * Short-lived state shared between server instances when the app runs serverless (ephemeral.ts):
 * rate limits, one-time codes, job progress. A long-running server keeps it in memory instead.
 */
export const ephemeral = pgTable(
	'ephemeral',
	{
		key: text().primaryKey(),
		value: text().notNull(),
		/** Milliseconds since the epoch. */
		expires_at: bigint({ mode: 'number' }).notNull()
	},
	(t) => [index('ephemeral_expires').on(t.expires_at)]
);

/**
 * Errors the app ran into, on the server or in visitors' browsers, one row per kind of error
 * (errors.ts), shown under Settings → Errors. Left out of backups, like `ephemeral`.
 */
export const error_reports = pgTable(
	'error_reports',
	{
		id: id(),
		/** What makes two errors the same kind: where it came from, its message and first frame. */
		fingerprint: text().notNull(),
		/** `server` or `browser`. */
		source: text().notNull(),
		name: text().notNull().default('Error'),
		message: text().notNull(),
		stack: text().notNull().default(''),
		/** The page or endpoint of the latest one. */
		path: text().notNull().default(''),
		method: text().notNull().default(''),
		user_agent: text().notNull().default(''),
		count: integer().notNull().default(1),
		first_seen: now(),
		last_seen: now(),
		resolved_at: text()
	},
	(t) => [
		uniqueIndex('error_reports_fingerprint').on(t.fingerprint),
		index('error_reports_last_seen').on(t.last_seen)
	]
);
