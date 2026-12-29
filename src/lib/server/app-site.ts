/**
 * What the iPhone app (ios/) asks for first and after each change of setting: whose site it is,
 * which features are on, what needs attention and how it looks. The app draws itself in the admin's
 * theme, and its previews of galleries in the site's or the album's own.
 */
import { adminAccount, MIN_PASSWORD_LENGTH } from './account.js';
import { unreadEnquiryCount } from './enquiries.js';
import { openErrorCount } from './errors.js';
import { listFonts } from './fonts.js';
import { serverless } from './runtime.js';
import { featureOn, getSettings } from './settings.js';
import { storage } from './storage/index.js';
import { adminPageTheme, appearanceVersion, listThemes, sitePageTheme } from './themes.js';
import { lastUpdateStatus, updatesOffered } from './updates.js';
import { applyContrast } from '#lib/theme-colors.js';

/** Goes up when the API changes in a way an older app couldn't use. */
export const APP_API_VERSION = 1;

/** Shown before signing in, so the app can tell a Gallery site from any other address. */
export function siteCard() {
	return { app: 'portfolio-gallery', api: APP_API_VERSION, title: getSettings().siteTitle };
}

export async function siteSession(origin: string) {
	const settings = getSettings();
	const fonts = listFonts();
	const font = (id: string) => {
		const found = fonts.find((f) => f.id === id);
		return found
			? { id: found.id, name: found.name, category: found.category }
			: { id: 'system', name: 'System', category: 'sans' as const };
	};
	const appearance = ({ id, scheme }: { id: string; scheme: string }) => ({ theme: id, scheme });
	const [unreadEnquiries, openErrors, update] = await Promise.all([
		featureOn('enquiries') ? unreadEnquiryCount() : 0,
		openErrorCount(),
		lastUpdateStatus()
	]);
	return {
		...siteCard(),
		origin,
		username: adminAccount()?.username ?? '',
		minPasswordLength: MIN_PASSWORD_LENGTH,
		features: settings.features,
		badges: {
			unreadEnquiries,
			openErrors,
			updateAvailable: update?.state === 'available' || update?.state === 'pull'
		},
		updatesOffered: updatesOffered(),
		serverless,
		storage: storage().kind,
		appearance: {
			version: appearanceVersion(),
			admin: appearance(adminPageTheme()),
			site: appearance(sitePageTheme()),
			headingFont: font(settings.headingFont),
			bodyFont: font(settings.bodyFont),
			radius: settings.radius,
			photoGap: settings.photoGap,
			themes: listThemes().map((theme) => ({
				id: theme.id,
				name: theme.name,
				light: applyContrast(theme.colors.light, settings.contrast),
				dark: applyContrast(theme.colors.dark, settings.contrast)
			}))
		}
	};
}
