/**
 * The admin's sidebar, in sections. Links to a feature that's turned off (Settings → Features)
 * are left out, and so is a section left with nothing in it.
 */
import LayoutDashboard from '@lucide/svelte/icons/layout-dashboard';
import Images from '@lucide/svelte/icons/images';
import Briefcase from '@lucide/svelte/icons/briefcase';
import Inbox from '@lucide/svelte/icons/inbox';
import Receipt from '@lucide/svelte/icons/receipt';
import ChartColumn from '@lucide/svelte/icons/chart-column';
import Aperture from '@lucide/svelte/icons/aperture';
import AppWindow from '@lucide/svelte/icons/tablet-smartphone';
import Smartphone from '@lucide/svelte/icons/smartphone';
import Plug from '@lucide/svelte/icons/plug';
import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
import ToggleRight from '@lucide/svelte/icons/toggle-right';
import Palette from '@lucide/svelte/icons/palette';
import HardDrive from '@lucide/svelte/icons/hard-drive';
import DatabaseBackup from '@lucide/svelte/icons/database-backup';
import RefreshCw from '@lucide/svelte/icons/refresh-cw';
import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
import type { Feature, Features } from '#lib/features.js';

export interface NavLink {
	href: string;
	label: string;
	icon: typeof Images;
	/** Only the exact address counts as being on this page (not the pages under it). */
	exact?: boolean;
	feature?: Feature;
}

export interface NavSection {
	id: string;
	label: string;
	links: NavLink[];
}

/** The cookie that remembers which sections are open (comma-separated ids). */
export const NAV_COOKIE = 'admin-nav';

/** Sections open until the owner closes them. The rest start closed. */
export const OPEN_BY_DEFAULT = ['work'];

export const DASHBOARD: NavLink = {
	href: '/admin',
	label: 'Dashboard',
	icon: LayoutDashboard,
	exact: true
};

export function adminNav(features: Features, options: { updates: boolean }): NavSection[] {
	const sections: NavSection[] = [
		{
			id: 'work',
			label: 'Work',
			links: [
				{ href: '/admin/albums', label: 'Galleries', icon: Images },
				{ href: '/admin/jobs', label: 'Jobs', icon: Briefcase, feature: 'jobs' },
				{ href: '/admin/enquiries', label: 'Enquiries', icon: Inbox, feature: 'enquiries' },
				{ href: '/admin/invoices', label: 'Invoices', icon: Receipt, feature: 'invoices' },
				{ href: '/admin/analytics', label: 'Analytics', icon: ChartColumn, feature: 'analytics' }
			]
		},
		{
			id: 'apps',
			label: 'Apps',
			links: [
				{ href: '/admin/lightroom', label: 'Lightroom', icon: Aperture, feature: 'lightroom' },
				{ href: '/admin/app', label: 'iPhone App', icon: AppWindow, feature: 'app' },
				{ href: '/admin/widgets', label: 'Widgets', icon: Smartphone, feature: 'widgets' },
				{ href: '/admin/mcp', label: 'MCP', icon: Plug, feature: 'mcp' }
			]
		},
		{
			id: 'settings',
			label: 'Settings',
			links: [
				{ href: '/admin/settings', label: 'General', icon: SlidersHorizontal, exact: true },
				{ href: '/admin/settings/features', label: 'Features', icon: ToggleRight },
				{ href: '/admin/settings/appearance', label: 'Appearance', icon: Palette },
				{ href: '/admin/settings/storage', label: 'Storage', icon: HardDrive },
				{ href: '/admin/settings/backups', label: 'Backups', icon: DatabaseBackup },
				...(options.updates
					? [{ href: '/admin/settings/updates', label: 'Updates', icon: RefreshCw }]
					: []),
				{ href: '/admin/settings/errors', label: 'Errors', icon: TriangleAlert }
			]
		}
	];
	return sections
		.map((section) => ({
			...section,
			links: section.links.filter((link) => !link.feature || features[link.feature])
		}))
		.filter((section) => section.links.length);
}

/** Whether `link` is the page at `path` (or, unless it's exact, a page under it). */
export function isCurrent(link: NavLink, path: string) {
	return link.exact ? path === link.href : path === link.href || path.startsWith(`${link.href}/`);
}
