/**
 * The kinds of notification (push and Discord), each turned on or off under Settings →
 * Notifications. Every kind is on for a new site.
 */
import type { Feature } from './features.js';

export const NOTIFICATIONS = [
	'enquiry',
	'albumDownload',
	'sectionDownload',
	'selectionDownload',
	'photoDownload',
	'error',
	'update'
] as const;

export type NotificationKind = (typeof NOTIFICATIONS)[number];
export type Notifications = Record<NotificationKind, boolean>;

export const ALL_NOTIFICATIONS: Notifications = Object.fromEntries(
	NOTIFICATIONS.map((kind) => [kind, true])
) as Notifications;

export interface NotificationInfo {
	id: NotificationKind;
	label: string;
	description: string;
	/** Only offered (and only sent) while this feature is on. */
	feature?: Feature;
}

export const NOTIFICATION_INFO: NotificationInfo[] = [
	{
		id: 'enquiry',
		label: 'New enquiries',
		description: 'When someone sends the enquiry form on the homepage.',
		feature: 'enquiries'
	},
	{
		id: 'albumDownload',
		label: 'Full album downloads',
		description: 'When a client downloads a whole album as a ZIP.'
	},
	{
		id: 'sectionDownload',
		label: 'Section downloads',
		description: 'When a client downloads one section of an album.'
	},
	{
		id: 'selectionDownload',
		label: 'Selected photos downloaded',
		description: 'When a client downloads photos they’ve picked as a ZIP.'
	},
	{
		id: 'photoDownload',
		label: 'Single photo downloads',
		description: 'Gathered into one notification per album each minute.'
	},
	{
		id: 'error',
		label: 'Errors',
		description:
			'The first time each kind of error happens, and if one comes back after you’ve marked it fixed. At most a few an hour.'
	},
	{
		id: 'update',
		label: 'Back online after an update',
		description: 'When a new version of the app has started and the site is up again.'
	}
];

/** Stored choices over the defaults (everything on), ignoring anything unknown. */
export function parseNotifications(
	value: unknown,
	fallback: Notifications = ALL_NOTIFICATIONS
): Notifications {
	const stored = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
	return Object.fromEntries(
		NOTIFICATIONS.map((kind) => [
			kind,
			typeof stored[kind] === 'boolean' ? stored[kind] : fallback[kind]
		])
	) as Notifications;
}

/** Choices from a form: a switch per kind, named `notify-<kind>`. */
export function notificationsFromForm(data: FormData): Notifications {
	return Object.fromEntries(
		NOTIFICATIONS.map((kind) => [kind, data.get(`notify-${kind}`) === 'on'])
	) as Notifications;
}
