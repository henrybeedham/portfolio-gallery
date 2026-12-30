/**
 * The one reminder to follow up a lead that hasn't replied. A server checks every hour. Serverless
 * hosting has nothing running between requests, so there it's checked after one, at most every
 * quarter of an hour per instance.
 */
import { all } from './db.js';
import { notify } from './discord.js';
import { background } from './runtime.js';
import { featureOn, notificationOn } from './settings.js';
import { plural, todayIso } from '#lib/utils.js';

/** Nobody wants to hear about it at midnight. */
const FROM_HOUR = 9;
const SERVERLESS_EVERY = 15 * 60_000;

export async function sendLeadReminders(now = new Date()): Promise<number> {
	if (!featureOn('leads') || !notificationOn('followUp') || now.getHours() < FROM_HOUR) return 0;
	// Marked before it's sent, in one statement, so two instances never send the same one.
	const due = await all<{ id: number; name: string }>(
		`UPDATE leads SET reminded_at = iso_now()
		 WHERE status = 'contacted' AND follow_up_on <= ? AND reminded_at IS NULL
		 RETURNING id, name`,
		todayIso(now)
	);
	if (!due.length) return 0;
	const names = due.slice(0, 5).map((lead) => lead.name);
	if (due.length > 5) names.push(`and ${due.length - 5} more`);
	await notify('followUp', {
		title: due.length === 1 ? 'Time to follow up' : `${plural(due.length, 'lead')} to follow up`,
		description: `No reply yet from ${names.join(', ')}.`,
		url: due.length === 1 ? `/admin/leads/${due[0].id}` : '/admin/leads?show=follow-up'
	});
	return due.length;
}

/** For a server that keeps running. */
export function startLeadReminders() {
	const check = () => background(sendLeadReminders());
	check();
	setInterval(check, 60 * 60_000).unref();
}

let checkedAt = 0;

/** For serverless hosting: called on every request. */
export function remindAfterRequest(now = Date.now()) {
	if (now - checkedAt < SERVERLESS_EVERY || !featureOn('leads')) return;
	checkedAt = now;
	background(sendLeadReminders());
}
