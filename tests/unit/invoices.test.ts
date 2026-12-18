import { describe, expect, test } from 'vitest';
import { parseBookingForm, startsAt } from '#lib/server/booking-form.js';
import {
	bookingStats,
	getBooking,
	invoiceState,
	linkInvoice,
	listBookings
} from '#lib/server/bookings.js';
import {
	calendarFeed,
	calendarToken,
	isCalendarToken,
	resetCalendarToken
} from '#lib/server/calendar.js';
import { run } from '#lib/server/db.js';
import {
	generateInvoiceNumber,
	getInvoice,
	invoiceFilename,
	isInvoiceNumberTaken,
	issueInvoice,
	newInvoice,
	parseInvoice,
	recordExternalInvoice,
	setInvoicePayment,
	updateInvoice
} from '#lib/server/invoices.js';
import { renderInvoicePdf } from '#lib/server/invoice-pdf.js';
import { taxYearCsv, taxYearInvoices, taxYearLabel, taxYearOf } from '#lib/server/tax-year.js';
import { listThemes } from '#lib/server/themes.js';
import { addDays, todayIso } from '#lib/utils.js';
import { invoiceInput, makeBooking, makeInvoice } from './helpers.js';

const form = (fields: Record<string, string>) => {
	const data = new FormData();
	for (const [key, value] of Object.entries(fields)) data.set(key, value);
	return data;
};

describe('job form', () => {
	test('a date and times become naive local values', async () => {
		const result = await parseBookingForm(
			form({
				title: ' Ball ',
				date: '2026-03-14',
				time: '18:00',
				end_time: '23:30',
				status: 'tentative'
			})
		);
		expect(result.ok && result.input).toMatchObject({
			title: 'Ball',
			startsAt: '2026-03-14T18:00',
			endsAt: '2026-03-14T23:30',
			status: 'tentative'
		});
	});

	test('an end before the start is the next day', async () => {
		const result = await parseBookingForm(
			form({ title: 'Late', date: '2026-12-31', time: '22:00', end_time: '02:00' })
		);
		expect(result.ok && result.input.endsAt).toBe('2027-01-01T02:00');
	});

	test('checks the date and times make sense', async () => {
		expect(await parseBookingForm(form({ title: '' }))).toMatchObject({
			ok: false,
			field: 'title'
		});
		expect(await parseBookingForm(form({ title: 'x', date: '14/03/2026' }))).toMatchObject({
			ok: false,
			field: 'date'
		});
		expect(await parseBookingForm(form({ title: 'x', end_time: '10:00' }))).toMatchObject({
			ok: false,
			field: 'date'
		});
		expect(
			await parseBookingForm(form({ title: 'x', date: '2026-01-01', end_time: '10:00' }))
		).toMatchObject({ ok: false, field: 'time' });
		expect(
			await parseBookingForm(
				form({ title: 'x', date: '2026-01-01', time: '10:00', end_time: '10:00' })
			)
		).toMatchObject({ ok: false, field: 'end_time' });
	});

	test('unknown statuses and billing addresses are dropped', async () => {
		const result = await parseBookingForm(
			form({ title: 'x', status: 'maybe', billing_address_id: '999' })
		);
		expect(result.ok && result.input).toMatchObject({
			status: 'confirmed',
			billingAddressId: null
		});
	});

	test('startsAt', () => {
		expect(startsAt('2026-01-01', '')).toBe('2026-01-01');
		expect(startsAt('2026-01-01', '9:00')).toBe('2026-01-01');
		expect(startsAt('', '09:00')).toBeNull();
	});
});

describe('invoice states', () => {
	const today = '2026-06-01';
	test.each([
		[
			{ draft: true, paidAt: '2026-05-01', paidAmount: 100, total: 100, dueDate: '2026-01-01' },
			'draft'
		],
		[
			{ draft: false, paidAt: '2026-05-01', paidAmount: 100, total: 100, dueDate: '2026-01-01' },
			'paid'
		],
		[
			{ draft: false, paidAt: '2026-05-01', paidAmount: 60, total: 100, dueDate: '2026-01-01' },
			'part-paid'
		],
		[{ draft: false, paidAt: null, paidAmount: 0, total: 100, dueDate: '2026-05-31' }, 'overdue'],
		[{ draft: false, paidAt: null, paidAmount: 0, total: 100, dueDate: '2026-06-01' }, 'unpaid'],
		[{ draft: false, paidAt: null, paidAmount: 0, total: 100, dueDate: null }, 'unpaid']
	] as const)('%o is %s', (invoice, state) => {
		expect(invoiceState(invoice, today)).toBe(state);
	});
});

describe('jobs and their invoices', () => {
	test('a job with no invoices is not invoiced and holds no fee', async () => {
		const job = await makeBooking();
		expect(job).toMatchObject({ payment: 'not-invoiced', total: 0, invoices: [] });
	});

	test('a shared invoice is split evenly, to the penny, and counted once', async () => {
		const a = await makeBooking({ title: 'A' });
		const b = await makeBooking({ title: 'B' });
		const c = await makeBooking({ title: 'C' });
		await makeInvoice({
			bookingIds: [a.id, b.id, c.id],
			items: [{ description: 'Three shoots', quantity: 1, rate: 10_000 }]
		});
		const shares = await Promise.all(
			[a, b, c].map(async (job) => (await getBooking(job.id))!.total)
		);
		expect(shares.reduce((sum, n) => sum + n, 0)).toBe(10_000);
		expect(Math.max(...shares) - Math.min(...shares)).toBeLessThanOrEqual(1);
		expect((await getBooking(a.id))!.invoices[0].sharedWith.map((j) => j.title).sort()).toEqual([
			'B',
			'C'
		]);
	});

	test('a cancelled job takes no share unless every job is cancelled', async () => {
		const live = await makeBooking();
		const cancelled = await makeBooking({ status: 'cancelled' });
		await makeInvoice({
			bookingIds: [live.id, cancelled.id],
			items: [{ description: 'x', quantity: 1, rate: 5000 }]
		});
		expect((await getBooking(live.id))!.total).toBe(5000);
		expect((await getBooking(cancelled.id))!.total).toBe(0);

		const gone1 = await makeBooking({ status: 'cancelled' });
		const gone2 = await makeBooking({ status: 'cancelled' });
		await makeInvoice({
			bookingIds: [gone1.id, gone2.id],
			items: [{ description: 'x', quantity: 1, rate: 3001 }]
		});
		expect((await getBooking(gone1.id))!.total + (await getBooking(gone2.id))!.total).toBe(3001);
	});

	test('payment state comes from issued invoices; drafts only when there’s nothing else', async () => {
		const yesterday = addDays(todayIso(), -1);
		const tomorrow = addDays(todayIso(), 1);
		const job = await makeBooking();
		await makeInvoice({ bookingIds: [job.id], draft: true });
		expect((await getBooking(job.id))!.payment).toBe('draft');

		const unpaid = await makeInvoice({ bookingIds: [job.id], dueDate: tomorrow });
		expect((await getBooking(job.id))!.payment).toBe('unpaid');

		const overdue = await makeInvoice({ bookingIds: [job.id], dueDate: yesterday });
		expect((await getBooking(job.id))!.payment).toBe('overdue');

		await setInvoicePayment(overdue.id, todayIso(), overdue.total);
		expect((await getBooking(job.id))!.payment).toBe('part-paid');
		await setInvoicePayment(unpaid.id, todayIso(), unpaid.total);
		expect((await getBooking(job.id))!.payment).toBe('paid');
	});

	test('a part payment leaves the job part-paid and the rest outstanding', async () => {
		const job = await makeBooking();
		const invoice = await makeInvoice({
			bookingIds: [job.id],
			items: [{ description: 'Shoot', quantity: 1, rate: 15_000 }]
		});
		await setInvoicePayment(invoice.id, todayIso(), 12_000);
		const booking = (await getBooking(job.id))!;
		expect(booking.payment).toBe('part-paid');
		expect(booking.invoices[0]).toMatchObject({ state: 'part-paid', paidAmount: 12_000 });
		const stats = await bookingStats();
		expect(stats.outstanding).toBeGreaterThanOrEqual(3000);
		expect(stats.paid).toBeGreaterThanOrEqual(12_000);
	});

	test('stats count outstanding and paid money from the invoices themselves', async () => {
		const before = await bookingStats();
		const job = await makeBooking();
		const sent = await makeInvoice({
			bookingIds: [job.id],
			items: [{ description: 'x', quantity: 1, rate: 700 }]
		});
		await makeInvoice({
			bookingIds: [job.id],
			draft: true,
			items: [{ description: 'x', quantity: 1, rate: 999 }]
		});
		expect((await bookingStats()).outstanding - before.outstanding).toBe(700);
		await setInvoicePayment(sent.id, todayIso(), sent.total);
		const after = await bookingStats();
		expect(after.outstanding - before.outstanding).toBe(0);
		expect(after.paid - before.paid).toBe(700);
	});

	test('jobs are listed earliest first with undated ones last', async () => {
		await makeBooking({ title: 'Undated', startsAt: null, endsAt: null });
		const dates = (await listBookings()).map((job) => job.startsAt);
		const dated = dates.filter(Boolean) as string[];
		expect(dated).toEqual([...dated].sort());
		expect(dates.at(-1)).toBeNull();
	});
});

describe('invoices', () => {
	test('numbers are 8 digits and never reuse an old one, even inside an imported list', async () => {
		const number = await generateInvoiceNumber();
		expect(number).toMatch(/^[1-9]\d{7}$/);
		await makeInvoice({ number: '11111111, 22222222', imported: true });
		expect(await isInvoiceNumberTaken('22222222')).toBe(true);
		expect(await isInvoiceNumberTaken('33333333')).toBe(false);
	});

	test('totals are worked out on save, with the discount', async () => {
		const invoice = await makeInvoice({
			items: [
				{ description: 'Hours', quantity: 2.5, rate: 6000 },
				{ description: 'Album', quantity: 1, rate: 5000 }
			],
			discount: { kind: 'percent', value: 10 }
		});
		expect(invoice.total).toBe(18_000);
	});

	test('a draft can’t be paid until it’s issued', async () => {
		const draft = await makeInvoice({ draft: true, paidAt: '2026-01-01' });
		expect(draft.paidAt).toBeNull();
		await updateInvoice(draft.id, { ...invoiceInput(), bookingIds: [], paidAt: '2026-01-01' });
		expect((await getInvoice(draft.id))!.paidAt).toBeNull();
	});

	test('issuing a draft dates it today and leaves the due date alone', async () => {
		const job = await makeBooking({ startsAt: `${addDays(todayIso(), 10)}T12:00`, endsAt: null });
		const draft = await makeInvoice({
			draft: true,
			bookingIds: [job.id],
			issueDate: '2020-01-01',
			dueDate: null
		});
		const { issueDate, dueDate } = await issueInvoice(draft);
		expect(issueDate).toBe(todayIso());
		expect(dueDate).toBeNull();
		expect(await getInvoice(draft.id)).toMatchObject({ draft: false, issueDate, dueDate: null });

		const chosen = await makeInvoice({ draft: true, dueDate: '2030-01-31' });
		await issueInvoice(chosen);
		expect((await getInvoice(chosen.id))!.dueDate).toBe('2030-01-31');
	});

	test('a new invoice prefills the job’s hours and client', async () => {
		const job = await makeBooking({
			client: 'Ada',
			startsAt: '2026-03-01T10:00',
			endsAt: '2026-03-01T13:30'
		});
		const input = await newInvoice([job]);
		expect(input).toMatchObject({ billToName: 'Ada', bookingIds: [job.id], draft: false });
		expect(input.items[0].quantity).toBe(3.5);
		// There's no default due date.
		expect(input.dueDate).toBeNull();
	});

	test('“Invoiced Elsewhere” replaces the draft, keeping its fee when no amount is given', async () => {
		const job = await makeBooking();
		const draft = await makeInvoice({
			bookingIds: [job.id],
			draft: true,
			items: [{ description: 'Fee', quantity: 1, rate: 4200 }]
		});
		expect(await recordExternalInvoice((await getBooking(job.id))!, { date: 'nope' })).toMatch(
			/date/
		);
		expect(
			await recordExternalInvoice((await getBooking(job.id))!, { date: '2026-02-01', amount: -5 })
		).toMatch(/amount/);
		expect(
			await recordExternalInvoice((await getBooking(job.id))!, {
				date: '2026-02-01',
				number: 'EXT-1'
			})
		).toBeNull();
		const record = (await getInvoice(draft.id))!;
		expect(record).toMatchObject({ draft: false, imported: true, number: 'EXT-1', total: 4200 });
		expect((await getBooking(job.id))!.invoices).toHaveLength(1);
	});

	test('filenames keep only safe characters', () => {
		expect(invoiceFilename('12345678')).toBe('Invoice 12345678.pdf');
		expect(invoiceFilename('../../etc/passwd')).toBe('Invoice etcpasswd.pdf');
	});
});

describe('parseInvoice', () => {
	const valid = () => ({
		issueDate: '2026-03-01',
		dueDate: '2026-03-31',
		items: [{ description: 'Photography', quantity: 2, rate: 5000 }],
		number: '12345678'
	});

	test('accepts a valid invoice and cleans it up', async () => {
		const result = await parseInvoice({
			...valid(),
			billToName: '  Ada  ',
			draft: true,
			style: 'nope'
		});
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.input).toMatchObject({ billToName: 'Ada', draft: true, imported: false });
			expect(result.input.style).toBeTruthy();
		}
	});

	test.each([
		[null, /Missing/],
		[{ ...valid(), issueDate: '01/03/2026' }, /invoice date/],
		[{ ...valid(), items: [] }, /at least one/],
		[{ ...valid(), items: [{ description: 'x', quantity: 1, rate: 12.5 }] }, /rate/],
		[{ ...valid(), items: [{ description: 'x', quantity: 'many', rate: 100 }] }, /quantity/],
		[{ ...valid(), discount: { kind: 'percent', value: 150 } }, /between 0 and 100/],
		[{ ...valid(), discount: { kind: 'amount', value: 1.5 } }, /discount amount/]
	])('refuses %o', async (raw, message) => {
		const result = await parseInvoice(raw);
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error).toMatch(message);
	});

	test('records part payments and defaults to the whole total when marked paid', async () => {
		const part = await parseInvoice({ ...valid(), paidAt: '2026-03-10', paidAmount: 6000 });
		expect(part.ok && part.input).toMatchObject({ paidAt: '2026-03-10', paidAmount: 6000 });
		const full = await parseInvoice({ ...valid(), paidAt: '2026-03-10' });
		expect(full.ok && full.input.paidAmount).toBe(10_000);
		const bad = await parseInvoice({ ...valid(), paidAt: '2026-03-10', paidAmount: -1 });
		expect(bad.ok).toBe(false);
		if (!bad.ok) expect(bad.error).toMatch(/amount paid/);
	});

	test('drops blank lines and job ids that don’t exist', async () => {
		const job = await makeBooking();
		const result = await parseInvoice({
			...valid(),
			items: [...valid().items, { description: '', quantity: 0, rate: 0 }],
			bookingIds: [job.id, job.id, 999_999, 'x']
		});
		expect(result.ok && result.input.items).toHaveLength(1);
		expect(result.ok && result.input.bookingIds).toEqual([job.id]);
	});
});

describe('PDF', () => {
	test.each(listThemes().map((theme) => theme.id))('renders in the %s style', async (style) => {
		const invoice = await makeInvoice({
			style,
			notes: 'Thank you — “quotes”, accents: café, symbols: £ × ✓',
			discount: { kind: 'amount', value: 500 }
		});
		const pdf = await renderInvoicePdf(invoice);
		expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
		expect(pdf.length).toBeGreaterThan(1000);
	});
});

describe('tax years', () => {
	test.each([
		['2026-04-05', 2025],
		['2026-04-06', 2026],
		['2026-01-01', 2025],
		['2026-12-31', 2026]
	])('%s is in %i', (day, year) => {
		expect(taxYearOf(day)).toBe(year);
	});

	test('labels', () => {
		expect(taxYearLabel(2025)).toBe('2025–26');
		expect(taxYearLabel(2099)).toBe('2099–00');
	});

	test('counts by paid or issued date, leaving drafts out', async () => {
		const paid = await makeInvoice({ issueDate: '2024-03-20', paidAt: '2024-04-10' });
		const issued = await makeInvoice({ issueDate: '2024-04-06', paidAt: null });
		const draft = await makeInvoice({ issueDate: '2024-05-01', draft: true });
		const byPaid = (await taxYearInvoices(2024, 'paid')).map((i) => i.id);
		const byIssue = (await taxYearInvoices(2024, 'issued')).map((i) => i.id);
		expect(byPaid).toContain(paid.id);
		expect(byPaid).not.toContain(issued.id);
		expect(byIssue).toContain(issued.id);
		expect(byIssue).not.toContain(paid.id);
		expect([...byPaid, ...byIssue]).not.toContain(draft.id);
	});

	test('the CSV escapes cells and defuses formulas', () => {
		const csv = taxYearCsv([
			{
				id: 1,
				number: '=HYPERLINK("http://evil")',
				client: 'Smith, "Jo"',
				jobs: '+1; -2',
				issueDate: '2026-04-06',
				dueDate: null,
				paidAt: '2026-04-07',
				paidAmount: 12_345,
				total: 12_345,
				imported: false
			}
		]);
		expect(csv.startsWith('﻿Invoice,Client')).toBe(true);
		expect(csv).toContain(`"'=HYPERLINK(""http://evil"")"`);
		expect(csv).toContain('"Smith, ""Jo"""');
		expect(csv).toContain("'+1; -2");
		expect(csv).toContain(',123.45,Paid,Made here');
		expect(csv.endsWith('\r\n')).toBe(true);
	});
});

describe('calendar feed', () => {
	test('the token is stable until reset, and checked exactly', async () => {
		const token = await calendarToken();
		expect(await calendarToken()).toBe(token);
		expect(await isCalendarToken(token)).toBe(true);
		expect(await isCalendarToken(token + 'x')).toBe(false);
		const fresh = await resetCalendarToken();
		expect(await isCalendarToken(token)).toBe(false);
		expect(await isCalendarToken(fresh)).toBe(true);
	});

	test('lists dated, non-cancelled jobs with floating times and no money', async () => {
		const timed = await makeBooking({
			title: 'Timed; job, with\nnewline',
			startsAt: '2026-07-04T18:15',
			endsAt: '2026-07-04T23:00'
		});
		const allDay = await makeBooking({ title: 'All day', startsAt: '2026-07-05', endsAt: null });
		await makeBooking({ title: 'Cancelled', status: 'cancelled' });
		await makeBooking({ title: 'Undated', startsAt: null, endsAt: null });
		await makeInvoice({
			bookingIds: [timed.id],
			items: [{ description: 'Secret fee', quantity: 1, rate: 99_999 }]
		});
		await run('UPDATE bookings SET notes = ? WHERE id = ?', 'A'.repeat(200), allDay.id);

		const feed = await calendarFeed('https://photos.example.com');
		expect(feed.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
		expect(feed).toContain('DTSTART:20260704T181500');
		expect(feed).toContain('DTEND:20260704T230000');
		expect(feed).toContain('DTSTART;VALUE=DATE:20260705');
		expect(feed).toContain('SUMMARY:Timed\\; job\\, with\\nnewline');
		expect(feed).not.toContain('Cancelled');
		expect(feed).not.toContain('Undated');
		expect(feed).not.toContain('999.99');
		for (const line of feed.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
	});
});

test('linking an invoice to a job twice is harmless', async () => {
	const job = await makeBooking();
	const invoice = await makeInvoice();
	await linkInvoice(job.id, invoice.id);
	await linkInvoice(job.id, invoice.id);
	expect((await getBooking(job.id))!.invoices).toHaveLength(1);
});
