import { saveSetting, setting } from './snapshot.js';
import { ALL_FEATURES, parseFeatures, type Feature } from '#lib/features.js';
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
	features: ALL_FEATURES,
	discordWebhook: '',
	errorNotifications: true,
	theme: 'harbour',
	scheme: 'system',
	adminTheme: '',
	adminScheme: '',
	headingFont: 'lora',
	bodyFont: 'inter',
	radius: 11,
	contrast: 100,
	textSize: 15,
	density: 'comfortable',
	photoGap: 10,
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

let cache: { from: string | undefined; settings: SiteSettings } | undefined;

/** The site settings, from the configuration loaded at startup (snapshot.ts). */
export function getSettings(): SiteSettings {
	const raw = setting('site');
	if (!cache || cache.from !== raw) {
		let stored: Partial<SiteSettings> = {};
		if (raw) {
			try {
				stored = JSON.parse(raw);
			} catch {
				stored = {};
			}
		}
		// Only known keys, so settings that have since been removed (like the old accent colour) drop out.
		const known = Object.entries(stored).filter(([key]) => key in defaultSettings);
		// Before Features, the enquiry form had its own switch; it decides whether Enquiries is on.
		const legacy = stored as { enquiryForm?: unknown };
		const fallback =
			typeof legacy.enquiryForm === 'boolean'
				? { ...ALL_FEATURES, enquiries: legacy.enquiryForm }
				: ALL_FEATURES;
		cache = {
			from: raw,
			settings: {
				...defaultSettings,
				...Object.fromEntries(known),
				features: parseFeatures(stored.features, fallback)
			}
		};
	}
	return cache.settings;
}

/** Whether a part of the app is on (Settings → Features). */
export function featureOn(feature: Feature): boolean {
	return getSettings().features[feature];
}

export async function updateSettings(patch: Partial<SiteSettings>): Promise<SiteSettings> {
	const next = { ...getSettings(), ...patch };
	await saveSetting('site', JSON.stringify(next));
	return getSettings();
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
