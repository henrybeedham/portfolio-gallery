/**
 * The site's configuration, read from the database once and kept in memory: every `settings` row
 * (site settings, invoice defaults, hidden themes…), the stored themes and the uploaded fonts (not
 * their files). Pages read it on every request, so the getters built on it (`getSettings`,
 * `listThemes`…) stay synchronous.
 *
 * A change goes to the database and then `configChanged()`, which reloads it here and bumps the
 * `revision` row. Several server instances (serverless hosting) each check that row now and then
 * (`refreshIfStale`) and reload when another instance has changed something.
 */
import { all, get, run, transaction } from './db.js';
import { serverless } from './runtime.js';

export interface FontRow {
	id: string;
	family: string;
	category: string;
}

export interface FontFileRow {
	id: number;
	font_id: string;
	weight_min: number;
	weight_max: number;
	style: 'normal' | 'italic';
	format: 'woff2' | 'woff' | 'truetype' | 'opentype';
	/** Bytes, for `fontsStamp`. */
	size: number;
}

export interface Snapshot {
	revision: number;
	settings: Map<string, string>;
	themes: { id: string; data: string }[];
	fonts: FontRow[];
	fontFiles: FontFileRow[];
}

let current: Snapshot | undefined;
let checkedAt = 0;

/** How often each serverless instance checks whether another has changed the configuration. */
const CHECK_EVERY = 3000;

export async function loadSnapshot(): Promise<Snapshot> {
	const [settings, themes, fonts, fontFiles] = await Promise.all([
		all<{ key: string; value: string }>('SELECT key, value FROM settings'),
		all<{ id: string; data: string }>('SELECT id, data FROM themes ORDER BY id'),
		all<FontRow>('SELECT id, family, category FROM fonts ORDER BY family'),
		all<FontFileRow>(
			`SELECT id, font_id, weight_min, weight_max, style, format, octet_length(data) AS size
			 FROM font_files
			 ORDER BY font_id, weight_min, style, id`
		)
	]);
	const map = new Map(settings.map((row) => [row.key, row.value]));
	current = {
		revision: Number(map.get('revision') ?? 0),
		settings: map,
		themes,
		fonts,
		fontFiles
	};
	checkedAt = Date.now();
	return current;
}

/** The configuration. `ready()` loads it before any request is handled. */
export function snapshot(): Snapshot {
	if (!current) throw new Error('[gallery] The configuration was read before it was loaded.');
	return current;
}

export function hasSnapshot() {
	return current !== undefined;
}

/** A `settings` row's value, as loaded. */
export function setting(key: string): string | undefined {
	return snapshot().settings.get(key);
}

/** Reloads the configuration after a change, and tells other instances to. */
export async function configChanged() {
	await run(
		`INSERT INTO settings (key, value) VALUES ('revision', '1')
		 ON CONFLICT (key) DO UPDATE SET value = (settings.value::bigint + 1)::text`
	);
	await loadSnapshot();
}

/** Saves a `settings` row and reloads the configuration. */
export async function saveSetting(key: string, value: string) {
	await transaction(async () => {
		await run(
			`INSERT INTO settings (key, value) VALUES (?, ?)
			 ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
			key,
			value
		);
	});
	await configChanged();
}

/** On serverless hosting, reloads the configuration if another instance has changed it. */
export async function refreshIfStale() {
	if (!serverless || !current || Date.now() - checkedAt < CHECK_EVERY) return;
	checkedAt = Date.now();
	const row = await get<{ value: string }>(`SELECT value FROM settings WHERE key = 'revision'`);
	if (Number(row?.value ?? 0) !== current.revision) await loadSnapshot();
}

/** Forgets the configuration (tests, and after a restore, before it's loaded again). */
export function clearSnapshot() {
	current = undefined;
}
