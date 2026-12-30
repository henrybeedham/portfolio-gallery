/**
 * The kinds of notification (push and Discord), each turned on or off under Settings →
 * Notifications. Every kind is on for a new site.
 */
import type { Feature } from './features.js';

export const NOTIFICATIONS = [
	'enquiry',
	'followUp',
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
	description?: string;
	/** Only offered (and only sent) while this feature is on. */
	feature?: Feature;
}

export const NOTIFICATION_INFO: NotificationInfo[] = [
	{
		id: 'enquiry',
		label: 'New enquiries',
		feature: 'enquiries'
	},
	{
		id: 'followUp',
		label: 'Leads to follow up',
		description: 'Once each, a week after you wrote.',
		feature: 'leads'
	},
	{
		id: 'albumDownload',
		label: 'Full album downloads'
	},
	{
		id: 'sectionDownload',
		label: 'Section downloads'
	},
	{
		id: 'selectionDownload',
		label: 'Selected photos downloaded'
	},
	{
		id: 'photoDownload',
		label: 'Single photo downloads',
		description: 'Batched per album, once a minute.'
	},
	{
		id: 'error',
		label: 'Errors'
	},
	{
		id: 'update',
		label: 'Back online after an update'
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
