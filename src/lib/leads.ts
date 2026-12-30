/**
 * Leads: businesses and events that might want a photographer, found and researched by the owner's
 * own AI app over MCP (or added by hand). Shared by the server and the admin's pages.
 */
export const LEAD_KINDS = ['business', 'event'] as const;
export type LeadKind = (typeof LEAD_KINDS)[number];

export const LEAD_STATUSES = ['new', 'contacted', 'replied', 'won', 'passed'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
	new: 'New',
	contacted: 'Contacted',
	replied: 'Replied',
	won: 'Won',
	passed: 'Passed'
};

/** How well a lead suits the photographer, 1 to 5. */
export const FIT_LABELS: Record<number, string> = {
	1: 'Weak fit',
	2: 'Possible fit',
	3: 'Fair fit',
	4: 'Good fit',
	5: 'Strong fit'
};

/** Days after first writing before a follow-up is due, unless another date is chosen. */
export const FOLLOW_UP_DAYS = 7;

export interface Lead {
	id: number;
	kind: LeadKind;
	name: string;
	/** What it is: “Restaurant”, “Design conference”. */
	category: string;
	location: string;
	website: string;
	contactName: string;
	email: string;
	phone: string;
	/** YYYY-MM-DD, for an event. */
	eventDate: string | null;
	/** 1 to 5, or null when nobody has judged it. */
	fit: number | null;
	fitReason: string;
	research: string;
	/** Web addresses the research came from. */
	sources: string[];
	subject: string;
	draft: string;
	/** The owner has changed the draft by hand, so an AI app shouldn't replace it unasked. */
	draftEdited: boolean;
	notes: string;
	status: LeadStatus;
	contactedOn: string | null;
	/** YYYY-MM-DD, while waiting for a reply. */
	followUpOn: string | null;
	/** The job made from it, if any. */
	bookingId: number | null;
	createdAt: string;
	updatedAt: string;
}

/** What the photographer does and wants, which searches and drafts work from. */
export interface LeadProfile {
	style: string;
	specialities: string;
	idealClients: string;
	areas: string;
	avoid: string;
	voice: string;
	/** Changed by hand, so an AI app shouldn't replace it unasked. */
	edited: boolean;
}

export type LeadProfileField = Exclude<keyof LeadProfile, 'edited'>;

export const LEAD_PROFILE_FIELDS: { id: LeadProfileField; label: string; hint: string }[] = [
	{ id: 'style', label: 'Style', hint: 'How your photographs look and feel.' },
	{ id: 'specialities', label: 'Specialities', hint: 'The work you do best.' },
	{ id: 'idealClients', label: 'Ideal clients', hint: 'Who you’d like to hear from.' },
	{ id: 'areas', label: 'Areas', hint: 'Where you work, and how far you’ll travel.' },
	{ id: 'avoid', label: 'Not interested in', hint: 'Work or places to leave out.' },
	{ id: 'voice', label: 'How you write', hint: 'The tone for drafts, and how you sign off.' }
];

/** Waiting for a reply for long enough that it's time to write again. */
export function followUpDue(lead: Pick<Lead, 'status' | 'followUpOn'>, today: string) {
	return lead.status === 'contacted' && !!lead.followUpOn && lead.followUpOn <= today;
}
