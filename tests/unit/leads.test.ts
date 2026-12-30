/** Leads: saving and researching them over MCP, the rules for drafts, follow-ups and jobs. */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { ALL_FEATURES } from '#lib/features.js';
import { getBooking } from '#lib/server/bookings.js';
import { dashboard } from '#lib/server/dashboard.js';
import { run } from '#lib/server/db.js';
import { sendLeadReminders } from '#lib/server/lead-reminders.js';
import {
	createLead,
	EMPTY_LEAD,
	followUpCount,
	getLead,
	getLeadProfile,
	leadsToFollowUp,
	listLeads,
	makeJobFromLead,
	parseLead,
	saveLeadProfile,
	setFollowUp,
	setLeadStatus,
	updateLead,
	webAddress
} from '#lib/server/leads.js';
import { TOOLS } from '#lib/server/mcp-tools.js';
import { getSettings, updateSettings } from '#lib/server/settings.js';
import { addDays, todayIso } from '#lib/utils.js';
import { makeAlbum, makeBooking } from './helpers.js';

const origin = 'https://photos.example.com';
const today = todayIso();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const tool = async (name: string, args: Record<string, unknown> = {}): Promise<any> =>
	TOOLS.find((item) => item.name === name)!.run(args, { origin });

const found = {
	kind: 'business',
	name: 'The Copper Kettle',
	location: 'York',
	website: 'https://www.copperkettle.example.com/',
	fit: 4,
	fitReason: 'New menu, and the pictures on the site are from 2019.',
	sources: ['https://copperkettle.example.com/menu']
};

const lead = (overrides = {}) => createLead({ ...EMPTY_LEAD, name: 'A Lead', ...overrides });

beforeAll(async () => {
	await updateSettings({ features: ALL_FEATURES });
});
beforeEach(async () => {
	await run('DELETE FROM leads');
});

describe('parsing', () => {
	test('only web addresses become links', () => {
		expect(webAddress('example.com/a')).toBe('https://example.com/a');
		expect(webAddress('javascript:alert(1)')).toBeNull();
		expect(webAddress('data:text/html,hi')).toBeNull();
		expect(parseLead({ name: 'X', website: 'javascript:alert(1)' })).toMatchObject({
			ok: false,
			field: 'website'
		});
		expect(parseLead({ name: 'X', sources: ['javascript:alert(1)', 'https://a.example'] })).toEqual(
			expect.objectContaining({
				input: expect.objectContaining({ sources: ['https://a.example/'] })
			})
		);
	});

	test('checks the name, email, date and fit', () => {
		expect(parseLead({})).toMatchObject({ ok: false, field: 'name' });
		// Nothing that would add recipients or a body to the email link.
		expect(parseLead({ name: 'X', email: 'a@b.com?bcc=c@d.com' })).toMatchObject({
			field: 'email'
		});
		expect(parseLead({ name: 'X', kind: 'event', eventDate: 'soon' })).toMatchObject({
			field: 'eventDate'
		});
		expect(parseLead({ name: 'X', fit: 9 })).toMatchObject({ field: 'fit' });
		expect(parseLead({ name: 'X', fit: '' })).toMatchObject({ ok: true, input: { fit: null } });
	});
});

describe('saving from an AI app', () => {
	test('saves good ones and says why others were skipped', async () => {
		const result = await tool('save_leads', {
			leads: [
				found,
				{ ...found, name: 'Copper Kettle York', website: 'copperkettle.example.com' },
				{ ...found, name: 'No Sources', website: '', sources: [] },
				{ ...found, name: 'Old Fair', website: '', kind: 'event', eventDate: '2020-01-01' }
			]
		});
		expect(result.saved.map((item: { name: string }) => item.name)).toEqual(['The Copper Kettle']);
		expect(result.skipped.map((item: { reason: string }) => item.reason)).toEqual([
			'Already saved (new).',
			'Give at least one web page it came from.',
			'The event has passed.'
		]);
	});

	test('one that was passed on doesn’t come back', async () => {
		const { saved } = await tool('save_leads', { leads: [found] });
		await setLeadStatus(saved[0].id, 'passed');
		const again = await tool('save_leads', { leads: [found] });
		expect(again.skipped[0]).toMatchObject({ lead: saved[0].id });
		expect(await listLeads()).toHaveLength(1);
	});

	test('the same event next year is a new lead', async () => {
		const event = { ...found, kind: 'event', eventDate: addDays(today, 30) };
		const next = { ...event, eventDate: addDays(today, 395) };
		expect((await tool('save_leads', { leads: [event, next] })).saved).toHaveLength(2);
	});

	test('the brief has portfolio albums, past jobs without clients, and saved leads', async () => {
		await makeAlbum({ title: 'Shown', slug: 'lead-shown', isPublic: true, showOnHome: true });
		await makeAlbum({ title: 'Linked', slug: 'lead-linked', isPublic: true, showOnHome: false });
		await makeBooking({ title: 'Summer Ball', client: 'Secret Client Ltd' });
		await lead({ name: 'Known' });
		const brief = await tool('get_lead_brief');
		const text = JSON.stringify(brief);
		expect(text).toContain(`${origin}/lead-shown`);
		expect(text).not.toContain('lead-linked');
		expect(text).toContain('Summer Ball');
		expect(text).not.toContain('Secret Client Ltd');
		expect(brief.savedLeads.map((item: { name: string }) => item.name)).toEqual(['Known']);
	});
});

describe('drafts', () => {
	test('leave out prices, past clients and private albums', async () => {
		await makeAlbum({ slug: 'draft-shown', isPublic: true, showOnHome: true });
		await makeAlbum({ slug: 'draft-private', isPublic: false, showOnHome: true });
		await makeBooking({ client: 'Hartley Events' });
		const id = await lead();
		const write = (draft: string) => tool('update_lead', { lead: id, draft });
		await expect(write('I charge £250 a day.')).rejects.toThrow(/price/);
		await expect(write('I shot for Hartley Events.')).rejects.toThrow(/past client/);
		await expect(write(`See ${origin}/draft-private.`)).rejects.toThrow(/portfolio album/);
		await write(`See ${origin}/draft-shown. Or ${origin}/ for more.`);
		expect((await getLead(id))?.draft).toContain('draft-shown');
	});

	test('one edited by hand isn’t replaced unasked', async () => {
		const id = await lead();
		await tool('update_lead', { lead: id, subject: 'Hello', draft: 'First' });
		await tool('update_lead', { lead: id, draft: 'Second' });
		const current = (await getLead(id))!;
		await updateLead(current, { ...current, draft: 'Mine' }, { byHand: true });
		await expect(tool('update_lead', { lead: id, draft: 'Third' })).rejects.toThrow(/edited/);
		// Other fields can still change.
		await tool('update_lead', { lead: id, research: 'More' });
		expect(await getLead(id)).toMatchObject({ draft: 'Mine', research: 'More', draftEdited: true });
		await tool('update_lead', { lead: id, draft: 'Third', replaceEdited: true });
		expect(await getLead(id)).toMatchObject({ draft: 'Third', draftEdited: false });
	});

	test('nor is a profile', async () => {
		await tool('update_lead_profile', { style: 'Quiet' });
		await saveLeadProfile({ style: 'Loud' }, { byHand: true });
		await expect(tool('update_lead_profile', { style: 'Quiet' })).rejects.toThrow(/edited/);
		await tool('update_lead_profile', { areas: 'York', replaceEdited: true });
		expect(getLeadProfile()).toMatchObject({ style: 'Loud', areas: 'York', edited: false });
	});
});

describe('follow-ups', () => {
	afterEach(() => vi.unstubAllGlobals());

	const morning = new Date(`${today}T10:00:00`);

	test('are due a week after contact, and end with a reply', async () => {
		const id = await lead();
		await setLeadStatus(id, 'contacted', addDays(today, -7));
		expect(await getLead(id)).toMatchObject({
			contactedOn: addDays(today, -7),
			followUpOn: today
		});
		expect((await leadsToFollowUp()).map((item) => item.id)).toEqual([id]);
		expect((await dashboard()).attention.followUps).toHaveLength(1);
		await setLeadStatus(id, 'replied');
		expect(await followUpCount()).toBe(0);
	});

	test('send one reminder, and another only for a new date', async () => {
		const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(null));
		vi.stubGlobal('fetch', fetch);
		await updateSettings({ discordWebhook: 'https://discord.com/api/webhooks/1/a' });
		const id = await lead({ name: 'Quiet Café' });
		await setLeadStatus(id, 'contacted', addDays(today, -8));
		expect(await sendLeadReminders(new Date(`${today}T07:00:00`))).toBe(0);

		const { notifications } = getSettings();
		await updateSettings({ notifications: { ...notifications, followUp: false } });
		expect(await sendLeadReminders(morning)).toBe(0);
		await updateSettings({ notifications });

		expect(await sendLeadReminders(morning)).toBe(1);
		expect(String(fetch.mock.calls[0][1].body)).toContain('Quiet Café');
		expect(await sendLeadReminders(morning)).toBe(0);
		await setFollowUp(id, today);
		expect(await sendLeadReminders(morning)).toBe(1);
		await updateSettings({ discordWebhook: '' });
	});
});

test('a lead becomes one tentative job, and is won', async () => {
	const date = addDays(today, 40);
	const id = await lead({ kind: 'event', name: 'Spring Fair', eventDate: date, email: 'a@b.com' });
	const job = (await makeJobFromLead(id))!;
	expect(await makeJobFromLead(id)).toBe(job);
	expect(await getBooking(job)).toMatchObject({
		title: 'Spring Fair',
		status: 'tentative',
		startsAt: date
	});
	expect(await getLead(id)).toMatchObject({ status: 'won', bookingId: job });
	expect(await makeJobFromLead(999_999)).toBeUndefined();
});
