import { get, run } from './db.js';
import type { PublicSettings, SiteSettings } from '#lib/types.js';

const defaultSettings: SiteSettings = {
	siteTitle: 'Photography',
	copyright: '© {year} {title}. All rights reserved.',
	heroTitle: 'Light, stillness\nand the moments\nin between',
	heroDescription:
		'Documentary and portrait photography for people, places and the quiet stories worth keeping.',
	heroImage: null,
	featuredAlbumId: null,
	galleriesIntro:
		'A collection of recent commissions, personal projects and client stories, gathered in one place.',
	aboutTitle: 'About',
	aboutText:
		'I photograph people and places with a patient, unobtrusive eye — looking for honest light and unguarded moments.\n\nEvery gallery is delivered privately, in full resolution, ready to download and keep.',
	contactEmail: '',
	contactPhone: '',
	showContactOnHome: true,
	enquiryForm: false,
	discordWebhook: '',
	theme: 'paper',
	scheme: 'light',
	adminTheme: '',
	adminScheme: '',
	headingFont: 'playfair-display',
	bodyFont: 'inter',
	radius: 0,
	contrast: 100,
	textSize: 15,
	density: 'comfortable',
	photoGap: 6,
	glass: 72,
	defaultDescription: '',
	defaultAlbumTheme: '',
	defaultAlbumScheme: '',
	defaultLayout: 'grid',
	defaultSort: 'oldest',
	defaultPublic: true,
	defaultShowOnHome: false,
	defaultExpiryDays: 0
};

let cache: SiteSettings | undefined;

export function getSettings(): SiteSettings {
	if (!cache) {
		const row = get<{ value: string }>(`SELECT value FROM settings WHERE key = 'site'`);
		let stored: Partial<SiteSettings> = {};
		if (row) {
			try {
				stored = JSON.parse(row.value);
			} catch {
				stored = {};
			}
		}
		// Only known keys, so settings that have since been removed (like the old accent colour) drop out.
		const known = Object.entries(stored).filter(([key]) => key in defaultSettings);
		cache = { ...defaultSettings, ...Object.fromEntries(known) };
	}
	return cache;
}

/** Forgets the cached settings, after the database is restored from a backup. */
export function resetSettings() {
	cache = undefined;
}

export function updateSettings(patch: Partial<SiteSettings>): SiteSettings {
	const next = { ...getSettings(), ...patch };
	run(
		`INSERT INTO settings (key, value) VALUES ('site', ?)
		 ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
		JSON.stringify(next)
	);
	cache = next;
	return next;
}

export function publicSettings(settings = getSettings()): PublicSettings {
	const { discordWebhook: _discordWebhook, ...rest } = settings;
	return rest;
}

/** When an album created now should expire, from the default in Settings, or null for never. */
export function defaultExpiresAt(now = Date.now()): string | null {
	const days = getSettings().defaultExpiryDays;
	return days > 0 ? new Date(now + days * 86_400_000).toISOString() : null;
}
