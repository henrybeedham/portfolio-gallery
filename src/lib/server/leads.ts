/**
 * Leads (src/lib/leads.ts): stored here, researched and drafted by the owner's AI app through the
 * MCP tools, and followed through to a job in the admin. The site never writes to anyone itself.
 */
import { listIndexableAlbums } from './albums.js';
import { createBooking, listBookings } from './bookings.js';
import { all, get, insert, placeholders, run, transaction } from './db.js';
import { getSettings } from './settings.js';
import { saveSetting, setting } from './snapshot.js';
import {
	FOLLOW_UP_DAYS,
	LEAD_KINDS,
	LEAD_PROFILE_FIELDS,
	type Lead,
	type LeadKind,
	type LeadProfile,
	type LeadProfileField,
	type LeadStatus
} from '#lib/leads.js';
import { addDays, isIsoDay, todayIso } from '#lib/utils.js';

interface LeadRow {
	id: number;
	kind: LeadKind;
	name: string;
	category: string;
	location: string;
	website: string;
	contact_name: string;
	email: string;
	phone: string;
	event_date: string | null;
	fit: number | null;
	fit_reason: string;
	research: string;
	sources: string;
	subject: string;
	draft: string;
	draft_edited: number;
	notes: string;
	status: LeadStatus;
	contacted_on: string | null;
	follow_up_on: string | null;
	booking_id: number | null;
	created_at: string;
	updated_at: string;
}

function mapLead(row: LeadRow): Lead {
	return {
		id: row.id,
		kind: row.kind,
		name: row.name,
		category: row.category,
		location: row.location,
		website: row.website,
		contactName: row.contact_name,
		email: row.email,
		phone: row.phone,
		eventDate: row.event_date,
		fit: row.fit,
		fitReason: row.fit_reason,
		research: row.research,
		sources: JSON.parse(row.sources),
		subject: row.subject,
		draft: row.draft,
		draftEdited: !!row.draft_edited,
		notes: row.notes,
		status: row.status,
		contactedOn: row.contacted_on,
		followUpOn: row.follow_up_on,
		bookingId: row.booking_id,
		createdAt: row.created_at,
		updatedAt: row.updated_at
	};
}

/* ------------------------------------------------------------------- input */

/** The parts of a lead that are written, by the form or an AI app. */
export type LeadInput = Pick<
	Lead,
	| 'kind'
	| 'name'
	| 'category'
	| 'location'
	| 'website'
	| 'contactName'
	| 'email'
	| 'phone'
	| 'eventDate'
	| 'fit'
	| 'fitReason'
	| 'research'
	| 'sources'
	| 'subject'
	| 'draft'
	| 'notes'
>;

const LIMITS = {
	name: 200,
	category: 100,
	location: 200,
	contactName: 120,
	email: 200,
	phone: 40,
	fitReason: 1000,
	research: 6000,
	subject: 200,
	draft: 6000,
	notes: 5000
};
const MULTILINE = new Set(['fitReason', 'research', 'draft', 'notes']);

export const EMPTY_LEAD: LeadInput = {
	kind: 'business',
	name: '',
	category: '',
	location: '',
	website: '',
	contactName: '',
	email: '',
	phone: '',
	eventDate: null,
	fit: null,
	fitReason: '',
	research: '',
	sources: [],
	subject: '',
	draft: '',
	notes: ''
};

/** A web address as a full http(s) one, or null. They become links, so nothing else is let in. */
export function webAddress(value: unknown): string | null {
	const text = String(value ?? '').trim();
	if (!text) return null;
	try {
		const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`);
		const web = url.protocol === 'https:' || url.protocol === 'http:';
		return web && url.hostname.includes('.') && url.href.length <= 1000 ? url.href : null;
	} catch {
		return null;
	}
}

type Parsed = { ok: true; input: LeadInput } | { ok: false; error: string; field: string };

/** Checks a lead's fields, from the admin's form or an MCP tool, over the lead as it stands. */
export function parseLead(
	values: Record<string, unknown>,
	current: LeadInput = EMPTY_LEAD
): Parsed {
	const input: LeadInput = { ...EMPTY_LEAD };
	for (const key of Object.keys(LIMITS) as (keyof typeof LIMITS)[]) {
		const text = String(values[key] ?? current[key])
			.replace(/\r\n/g, '\n')
			.trim()
			.slice(0, LIMITS[key]);
		input[key] = MULTILINE.has(key) ? text : text.replace(/\s+/g, ' ');
	}
	const pick = (key: 'kind' | 'website' | 'eventDate' | 'fit' | 'sources'): unknown =>
		values[key] === undefined ? current[key] : values[key];

	const kind = pick('kind') as LeadKind;
	if (!LEAD_KINDS.includes(kind)) {
		return { ok: false, error: 'Choose a business or an event.', field: 'kind' };
	}
	input.kind = kind;
	if (!input.name) return { ok: false, error: 'Add a name.', field: 'name' };
	if (input.email && !/^[^\s@,;?&]+@[^\s@,;?&]+\.[^\s@,;?&]+$/.test(input.email)) {
		return { ok: false, error: 'That email address doesn’t look right.', field: 'email' };
	}
	const website = pick('website');
	if (website) {
		const address = webAddress(website);
		if (!address) {
			return { ok: false, error: 'That web address doesn’t look right.', field: 'website' };
		}
		input.website = address;
	}
	const eventDate = pick('eventDate');
	if (kind === 'event' && eventDate) {
		if (typeof eventDate !== 'string' || !isIsoDay(eventDate)) {
			return { ok: false, error: 'Check the event’s date.', field: 'eventDate' };
		}
		input.eventDate = eventDate;
	}
	const fit = pick('fit');
	if (fit !== null && fit !== '') {
		const n = Number(fit);
		if (!Number.isInteger(n) || n < 1 || n > 5) {
			return { ok: false, error: 'Fit should be from 1 to 5.', field: 'fit' };
		}
		input.fit = n;
	}
	const sources = pick('sources');
	if (Array.isArray(sources)) {
		input.sources = [
			...new Set(sources.map(webAddress).filter((address) => address !== null))
		].slice(0, 12);
	}
	return { ok: true, input };
}

/* ------------------------------------------------------------------ storage */

const COLUMNS =
	'kind, name, category, location, website, contact_name, email, phone, event_date, fit, fit_reason, research, sources, subject, draft, notes';

const values = (input: LeadInput) => [
	input.kind,
	input.name,
	input.category,
	input.location,
	input.website,
	input.contactName,
	input.email,
	input.phone,
	input.eventDate,
	input.fit,
	input.fitReason,
	input.research,
	JSON.stringify(input.sources),
	input.subject,
	input.draft,
	input.notes
];

export async function listLeads(): Promise<Lead[]> {
	// Strongest first; ones nobody has judged go last.
	return (await all<LeadRow>('SELECT * FROM leads ORDER BY fit DESC NULLS LAST, id DESC')).map(
		mapLead
	);
}

export async function getLead(id: number): Promise<Lead | undefined> {
	const row = await get<LeadRow>('SELECT * FROM leads WHERE id = ?', id);
	return row && mapLead(row);
}

/** `byHand` marks a draft written in the admin, so an AI app asks before replacing it. */
export async function createLead(input: LeadInput, { byHand = false } = {}): Promise<number> {
	return insert(
		`INSERT INTO leads (${COLUMNS}, draft_edited)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		...values(input),
		byHand && !!(input.subject || input.draft)
	);
}

export async function updateLead(lead: Lead, input: LeadInput, { byHand = false } = {}) {
	const changed = input.subject !== lead.subject || input.draft !== lead.draft;
	const edited = !changed ? lead.draftEdited : byHand && !!(input.subject || input.draft);
	await run(
		`UPDATE leads SET kind = ?, name = ?, category = ?, location = ?, website = ?,
			contact_name = ?, email = ?, phone = ?, event_date = ?, fit = ?, fit_reason = ?,
			research = ?, sources = ?, subject = ?, draft = ?, notes = ?, draft_edited = ?,
			updated_at = iso_now()
		 WHERE id = ?`,
		...values(input),
		edited,
		lead.id
	);
}

/** Moves a lead along. Writing to someone starts the wait for a reply; anything else ends it. */
export async function setLeadStatus(id: number, status: LeadStatus, today = todayIso()) {
	if (status === 'contacted') {
		await run(
			`UPDATE leads SET status = 'contacted', contacted_on = ?, follow_up_on = ?,
				reminded_at = NULL, updated_at = iso_now()
			 WHERE id = ? AND status <> 'contacted'`,
			today,
			addDays(today, FOLLOW_UP_DAYS),
			id
		);
		return;
	}
	await run(
		`UPDATE leads SET status = ?, follow_up_on = NULL, reminded_at = NULL, updated_at = iso_now()
		 WHERE id = ?`,
		status,
		id
	);
}

/** Another day to follow up a lead that's waiting for a reply, or null for none. */
export async function setFollowUp(id: number, day: string | null) {
	await run(
		`UPDATE leads SET follow_up_on = ?, reminded_at = NULL, updated_at = iso_now()
		 WHERE id = ? AND status = 'contacted'`,
		day,
		id
	);
}

export async function deleteLead(id: number) {
	await run('DELETE FROM leads WHERE id = ?', id);
}

/** Leads due a follow-up, longest waiting first. */
export async function leadsToFollowUp(today = todayIso()): Promise<Lead[]> {
	return (
		await all<LeadRow>(
			`SELECT * FROM leads WHERE status = 'contacted' AND follow_up_on <= ?
			 ORDER BY follow_up_on, id`,
			today
		)
	).map(mapLead);
}

export async function followUpCount(today = todayIso()): Promise<number> {
	return (await get<{ n: number }>(
		`SELECT COUNT(*) AS n FROM leads WHERE status = 'contacted' AND follow_up_on <= ?`,
		today
	))!.n;
}

/**
 * Makes a tentative job from a lead and marks it won. A lead that already has a job returns that
 * one.
 */
export async function makeJobFromLead(id: number): Promise<number | undefined> {
	return transaction(async () => {
		const lead = await getLead(id);
		if (!lead) return undefined;
		if (lead.bookingId) return lead.bookingId;
		const contact = [lead.contactName, lead.email, lead.phone].filter(Boolean).join(' · ');
		const bookingId = await createBooking({
			title: lead.name,
			client: lead.name,
			billingAddressId: null,
			location: lead.location,
			startsAt: lead.eventDate,
			endsAt: null,
			status: 'tentative',
			delivered: false,
			notes: [contact && `Contact: ${contact}`, lead.notes].filter(Boolean).join('\n\n')
		});
		await setLeadStatus(id, 'won');
		await run('UPDATE leads SET booking_id = ? WHERE id = ?', bookingId, id);
		return bookingId;
	});
}

/** A website without what varies between links to the same page. */
function siteKey(address: string) {
	const url = webAddress(address);
	if (!url) return '';
	const { hostname, pathname } = new URL(url);
	return `${hostname.replace(/^www\./, '')}${pathname.replace(/\/+$/, '')}`.toLowerCase();
}

/** The lead already here for the same business or event, whatever became of it. */
export function findDuplicate(input: LeadInput, leads: Lead[]): Lead | undefined {
	const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
	const site = siteKey(input.website);
	return leads.find((lead) => {
		if (lead.kind !== input.kind) return false;
		// This year's event isn't last year's, though its name and website are the same.
		if (lead.eventDate && input.eventDate && lead.eventDate !== input.eventDate) return false;
		if (site && siteKey(lead.website) === site) return true;
		return (
			same(lead.name, input.name) &&
			(!lead.location || !input.location || same(lead.location, input.location))
		);
	});
}

/* ------------------------------------------------------------------ profile */

const PROFILE_KEY = 'lead-profile';

export function getLeadProfile(): LeadProfile {
	let stored: Partial<LeadProfile> = {};
	try {
		stored = JSON.parse(setting(PROFILE_KEY) ?? '{}');
	} catch {
		// Unreadable: start again.
	}
	return {
		...(Object.fromEntries(
			LEAD_PROFILE_FIELDS.map(({ id }) => [id, typeof stored[id] === 'string' ? stored[id] : ''])
		) as Record<LeadProfileField, string>),
		edited: stored.edited === true
	};
}

export const profileIsEmpty = (profile: LeadProfile) =>
	LEAD_PROFILE_FIELDS.every(({ id }) => !profile[id]);

export async function saveLeadProfile(changes: Record<string, unknown>, { byHand = false } = {}) {
	const next = getLeadProfile();
	for (const { id } of LEAD_PROFILE_FIELDS) {
		if (typeof changes[id] === 'string') {
			next[id] = changes[id].replace(/\r\n/g, '\n').trim().slice(0, 2000);
		}
	}
	next.edited = byHand && !profileIsEmpty(next);
	await saveSetting(PROFILE_KEY, JSON.stringify(next));
	return next;
}

/* ------------------------------------------------------------------- drafts */

/** The albums a draft may link to: the ones on the homepage, never a client's private link. */
export async function portfolioAlbums() {
	const slugs = (await listIndexableAlbums()).map((album) => album.slug);
	return all<{ title: string; slug: string; description: string; date: string | null }>(
		`SELECT title, slug, description, album_date AS date FROM albums
		 WHERE slug IN (${placeholders(slugs.length)}) ORDER BY album_date DESC NULLS LAST, id DESC`,
		...slugs
	);
}

/**
 * What's wrong with a draft an AI app wrote, or null. Past jobs help it judge a lead, but clients
 * and prices stay out of what's sent, and links go only to albums that are on the homepage.
 */
export async function draftProblem(
	input: Pick<LeadInput, 'name' | 'subject' | 'draft'>,
	origin: string
): Promise<string | null> {
	const text = `${input.subject}\n${input.draft}`;
	if (/[£$€]\s?\d|\b\d[\d,.]*\s?(?:GBP|USD|EUR|pounds?|quid)\b/i.test(text)) {
		return 'The draft mentions a price. Leave prices out; the photographer will talk about them.';
	}

	const host = new URL(origin).host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const links = [...text.matchAll(new RegExp(`${host}/([^\\s/?#)\\]>"'’”,.;:!]*)`, 'gi'))];
	const slugs = links.map((match) => match[1].toLowerCase()).filter(Boolean);
	if (slugs.length) {
		const allowed = new Set((await portfolioAlbums()).map((album) => album.slug.toLowerCase()));
		const wrong = slugs.find((slug) => !allowed.has(slug));
		if (wrong) {
			return `The draft links to “/${wrong}”, which isn’t a portfolio album. Use only the album links from get_lead_brief.`;
		}
	}

	if (getSettings().features.jobs) {
		// One-word names are too often ordinary words to look for.
		const lower = text.toLowerCase();
		const own = input.name.toLowerCase();
		const named = (await listBookings()).some((job) => {
			const client = job.client.trim().toLowerCase();
			return client.includes(' ') && !own.includes(client) && lower.includes(client);
		});
		if (named) return 'The draft names a past client. Describe the kind of work instead.';
	}
	return null;
}
