import crypto from 'node:crypto';
import { all, get, run, transaction, insert } from './db.js';
import { billingAddressText, getBillingAddress, getInvoiceSettings } from './billing.js';
import { getBooking, invoiceState } from './bookings.js';
import { getTheme, hasTheme } from './themes.js';
import { invoiceTotal } from '#lib/money.js';
import type {
	Booking,
	InvoiceDiscount,
	InvoiceDocument,
	InvoiceItem,
	InvoiceSender,
	InvoiceSummary,
	JobRef
} from '#lib/types.js';
import { isIsoDay, jobHours, todayIso } from '#lib/utils.js';

export interface Invoice extends InvoiceDocument {
	id: number;
	bookingIds: number[];
	billingAddressId: number | null;
	/** Not sent yet: it holds the expected fee and is dated when it's issued. */
	draft: boolean;
	/** Sent from another platform, or converted from a job's old fee or paid tick; there's no PDF. */
	imported: boolean;
	total: number;
	createdAt: string;
	updatedAt: string;
}

export type InvoiceInput = Omit<Invoice, 'id' | 'total' | 'createdAt' | 'updatedAt'>;

interface InvoiceRow {
	id: number;
	number: string;
	billing_address_id: number | null;
	issue_date: string;
	due_date: string | null;
	bill_to_name: string;
	bill_to_address: string;
	sender: string;
	payment_details: string;
	notes: string;
	items: string;
	discount: string | null;
	total: number;
	style: string;
	paid_at: string | null;
	paid_amount: number;
	draft: number;
	imported: number;
	created_at: string;
	updated_at: string;
}

function parseJson<T>(value: string, fallback: T): T {
	try {
		return JSON.parse(value) ?? fallback;
	} catch {
		return fallback;
	}
}

async function invoiceJobIds(invoiceId: number) {
	return (
		await all<{ booking_id: number }>(
			'SELECT booking_id FROM invoice_bookings WHERE invoice_id = ? ORDER BY booking_id',
			invoiceId
		)
	).map((row) => row.booking_id);
}

async function setInvoiceJobs(invoiceId: number, bookingIds: number[]) {
	await run('DELETE FROM invoice_bookings WHERE invoice_id = ?', invoiceId);
	for (const bookingId of bookingIds) {
		await run(
			'INSERT INTO invoice_bookings (invoice_id, booking_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
			invoiceId,
			bookingId
		);
	}
}

async function mapInvoice(row: InvoiceRow): Promise<Invoice> {
	return {
		id: row.id,
		number: row.number,
		bookingIds: await invoiceJobIds(row.id),
		billingAddressId: row.billing_address_id,
		issueDate: row.issue_date,
		dueDate: row.due_date,
		billToName: row.bill_to_name,
		billToAddress: row.bill_to_address,
		sender: { name: '', address: '', phone: '', email: '', ...parseJson(row.sender, {}) },
		paymentDetails: row.payment_details,
		notes: row.notes,
		items: parseJson<InvoiceItem[]>(row.items, []),
		discount: row.discount ? parseJson<InvoiceDiscount | null>(row.discount, null) : null,
		total: row.total,
		style: row.style,
		paidAt: row.paid_at,
		paidAmount: row.paid_amount,
		draft: !!row.draft,
		imported: !!row.imported,
		createdAt: row.created_at,
		updatedAt: row.updated_at
	};
}

/** Checks invoices made here and the numbers on imported records (which can list several). */
export async function isInvoiceNumberTaken(number: string): Promise<boolean> {
	if (await get('SELECT 1 FROM invoices WHERE number = ?', number)) return true;
	return (
		await all<{ number: string }>(
			"SELECT number FROM invoices WHERE imported = 1 AND number LIKE '%,%'"
		)
	).some((row) => row.number.split(/,\s*/).includes(number));
}

/** A random 8-digit number (never starting with 0) that no invoice, old or new, has used. */
export async function generateInvoiceNumber(): Promise<string> {
	for (let attempt = 0; attempt < 1000; attempt++) {
		const number = String(crypto.randomInt(10_000_000, 100_000_000));
		if (!(await isInvoiceNumberTaken(number))) return number;
	}
	throw new Error('Could not find an unused invoice number.');
}

export async function listInvoices(): Promise<InvoiceSummary[]> {
	const today = todayIso();
	const jobs = new Map<number, JobRef[]>();
	for (const link of await all<JobRef & { invoice_id: number }>(
		`SELECT l.invoice_id, b.id, b.title
		 FROM invoice_bookings l JOIN bookings b ON b.id = l.booking_id
		 ORDER BY b.starts_at NULLS FIRST, b.id`
	)) {
		const job = { id: link.id, title: link.title };
		jobs.set(link.invoice_id, [...(jobs.get(link.invoice_id) ?? []), job]);
	}
	return (
		await all<{
			id: number;
			number: string;
			bill_to_name: string;
			issue_date: string;
			due_date: string | null;
			total: number;
			paid_at: string | null;
			paid_amount: number;
			draft: number;
			imported: number;
			style: string;
		}>(
			`SELECT id, number, bill_to_name, issue_date, due_date, total, paid_at, paid_amount, draft, imported, style
		 FROM invoices ORDER BY draft DESC, issue_date DESC, id DESC`
		)
	).map((row) => ({
		id: row.id,
		number: row.number,
		jobs: jobs.get(row.id) ?? [],
		billToName: row.bill_to_name,
		issueDate: row.issue_date,
		dueDate: row.due_date,
		total: row.total,
		paidAt: row.paid_at,
		paidAmount: row.paid_amount,
		state: invoiceState(
			{
				draft: !!row.draft,
				paidAt: row.paid_at,
				paidAmount: row.paid_amount,
				total: row.total,
				dueDate: row.due_date
			},
			today
		),
		imported: !!row.imported,
		style: row.style
	}));
}

export async function getInvoice(id: number): Promise<Invoice | undefined> {
	const row = await get<InvoiceRow>('SELECT * FROM invoices WHERE id = ?', id);
	return row && (await mapInvoice(row));
}

/**
 * What the paid fields store: a draft is never paid, and with no payment date nothing has been
 * paid. The amount is kept within the invoice's total.
 */
function paymentFields(total: number, paidAt: string | null, paidAmount: number) {
	if (!paidAt) return { paidAt: null, paidAmount: 0 };
	return { paidAt, paidAmount: Math.min(Math.max(paidAmount, 0), total) };
}

export async function createInvoice(input: InvoiceInput): Promise<number> {
	return transaction(async () => {
		const paid = input.draft
			? { paidAt: null, paidAmount: 0 }
			: paymentFields(invoiceTotal(input.items, input.discount), input.paidAt, input.paidAmount);
		const id = await insert(
			`INSERT INTO invoices (number, billing_address_id, issue_date, due_date, bill_to_name,
				bill_to_address, sender, payment_details, notes, items, discount, total, style, paid_at,
				paid_amount, draft, imported)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			input.number,
			input.billingAddressId,
			input.issueDate,
			input.dueDate,
			input.billToName,
			input.billToAddress,
			JSON.stringify(input.sender),
			input.paymentDetails,
			input.notes,
			JSON.stringify(input.items),
			input.discount && JSON.stringify(input.discount),
			invoiceTotal(input.items, input.discount),
			input.style,
			paid.paidAt,
			paid.paidAmount,
			input.draft,
			input.imported
		);
		await setInvoiceJobs(id, input.bookingIds);
		return id;
	});
}

/**
 * The number, draft and imported flags never change here; issuing a draft is `issueInvoice`.
 * A draft can't be paid until it's issued.
 */
export async function updateInvoice(id: number, input: InvoiceInput) {
	await transaction(async () => {
		const total = invoiceTotal(input.items, input.discount);
		const paid = paymentFields(total, input.paidAt, input.paidAmount);
		await run(
			`UPDATE invoices SET billing_address_id = ?, issue_date = ?, due_date = ?, bill_to_name = ?,
				bill_to_address = ?, sender = ?, payment_details = ?, notes = ?, items = ?, discount = ?, total = ?,
				style = ?, paid_at = CASE WHEN draft = 1 THEN NULL ELSE ? END,
				paid_amount = CASE WHEN draft = 1 THEN 0 ELSE ? END,
				updated_at = iso_now()
			 WHERE id = ?`,
			input.billingAddressId,
			input.issueDate,
			input.dueDate,
			input.billToName,
			input.billToAddress,
			JSON.stringify(input.sender),
			input.paymentDetails,
			input.notes,
			JSON.stringify(input.items),
			input.discount && JSON.stringify(input.discount),
			total,
			input.style,
			paid.paidAt,
			paid.paidAmount,
			id
		);
		await setInvoiceJobs(id, input.bookingIds);
	});
}

/**
 * Sends a draft: it's dated today. Its due date is left as it is: there's no default, so it's only
 * set when you've chosen one.
 */
export async function issueInvoice(
	invoice: Invoice
): Promise<{ issueDate: string; dueDate: string | null }> {
	const issueDate = todayIso();
	await run(
		`UPDATE invoices SET draft = 0, issue_date = ?, updated_at = iso_now() WHERE id = ?`,
		issueDate,
		invoice.id
	);
	return { issueDate, dueDate: invoice.dueDate };
}

/**
 * Records what's been paid of an issued invoice: the date of the payment (null for unpaid) and
 * the amount, in pence. Part payments leave the invoice part-paid until the amount reaches the
 * total.
 */
export async function setInvoicePayment(id: number, paidAt: string | null, paidAmount: number) {
	await run(
		`UPDATE invoices SET paid_at = ?, paid_amount = ?, updated_at = iso_now() WHERE id = ?`,
		paidAt,
		paidAmount,
		id
	);
}

export async function deleteInvoice(id: number) {
	await run('DELETE FROM invoices WHERE id = ?', id);
}

/**
 * Records an invoice sent from another platform as an imported record. A draft on the job becomes
 * that record, so its fee isn't counted twice. A blank amount keeps the draft's fee. Returns an
 * error message if the details aren't usable.
 */
export async function recordExternalInvoice(
	booking: Booking,
	raw: Record<string, unknown>
): Promise<string | null> {
	const issueDate = day(raw.date);
	if (!issueDate) return 'Please set the date you invoiced.';
	const amount = raw.amount == null ? null : Number(raw.amount);
	if (amount !== null && (!Number.isInteger(amount) || amount < 0 || amount > 100_000_000)) {
		return 'Check the amount.';
	}
	const number = text(raw.number, 40);
	const paidAt = day(raw.paidAt);
	const settings = getInvoiceSettings();
	const fee = [{ description: settings.itemDescription, quantity: 1, rate: amount ?? 0 }];

	const ref = booking.invoices.find((invoice) => invoice.state === 'draft');
	const draft = ref && (await getInvoice(ref.id));
	if (draft) {
		const keep = amount === null || amount === draft.total;
		const items = keep ? draft.items : fee;
		const discount = keep ? draft.discount : null;
		const total = invoiceTotal(items, discount);
		// An external record marked paid was paid in full.
		const paid = paidAt ? { paidAt, paidAmount: total } : { paidAt: null, paidAmount: 0 };
		await run(
			`UPDATE invoices SET number = ?, issue_date = ?, due_date = NULL, items = ?, discount = ?,
				total = ?, paid_at = ?, paid_amount = ?,
				draft = 0, imported = 1, updated_at = iso_now()
			 WHERE id = ?`,
			number,
			issueDate,
			JSON.stringify(items),
			discount && JSON.stringify(discount),
			total,
			paid.paidAt,
			paid.paidAmount,
			draft.id
		);
		return null;
	}

	const address = await getBillingAddress(booking.billingAddressId);
	await createInvoice({
		number,
		bookingIds: [booking.id],
		billingAddressId: address?.id ?? null,
		issueDate,
		dueDate: null,
		billToName: booking.client || booking.title,
		billToAddress: address ? billingAddressText(address) : '',
		sender: { name: '', address: '', phone: '', email: '' },
		paymentDetails: '',
		notes: '',
		items: fee,
		discount: null,
		style: settings.style,
		paidAt,
		// An external record marked paid was paid in full.
		paidAmount: amount ?? 0,
		draft: false,
		imported: true
	});
	return null;
}

/** A new invoice filled in from your invoice settings and, optionally, its jobs. */
export async function newInvoice(bookings: Booking[] = []): Promise<InvoiceInput> {
	const settings = getInvoiceSettings();
	const issueDate = todayIso();
	const booking = bookings[0];
	const address = await getBillingAddress(booking?.billingAddressId);
	const hours = bookings.reduce((sum, job) => sum + (jobHours(job.startsAt, job.endsAt) ?? 0), 0);

	return {
		number: await generateInvoiceNumber(),
		bookingIds: bookings.map((job) => job.id),
		billingAddressId: address?.id ?? null,
		issueDate,
		// There's no default due date: it's only set when you choose one.
		dueDate: null,
		billToName: booking ? booking.client || booking.title : '',
		billToAddress: address ? billingAddressText(address) : '',
		sender: { ...settings.sender },
		paymentDetails: settings.paymentDetails,
		notes: settings.notes,
		items: [
			{
				description: settings.itemDescription,
				quantity: Math.round(hours * 100) / 100 || 1,
				rate: settings.hourlyRate
			}
		],
		discount: null,
		style: getTheme(settings.style).id,
		paidAt: null,
		paidAmount: 0,
		draft: false,
		imported: false
	};
}

/* ------------------------------------------------------------------ parsing */

function text(value: unknown, max: number) {
	return typeof value === 'string' ? value.replace(/\r\n/g, '\n').trim().slice(0, max) : '';
}

function day(value: unknown): string | null {
	const s = text(value, 10);
	return isIsoDay(s) ? s : null;
}

function id(value: unknown): number | null {
	const n = Number(value);
	return Number.isInteger(n) && n > 0 ? n : null;
}

type InvoiceParseResult = { ok: true; input: InvoiceInput } | { ok: false; error: string };

/** Validates an invoice sent by the editor (as JSON). `draft` only matters when creating one. */
export async function parseInvoice(raw: unknown): Promise<InvoiceParseResult> {
	if (!raw || typeof raw !== 'object') return { ok: false, error: 'Missing invoice details.' };
	const body = raw as Record<string, unknown>;

	const issueDate = day(body.issueDate);
	if (!issueDate) return { ok: false, error: 'Please set the invoice date.' };
	const dueDate = day(body.dueDate);

	const rawItems = Array.isArray(body.items) ? body.items.slice(0, 50) : [];
	const items: InvoiceItem[] = [];
	for (const entry of rawItems) {
		if (!entry || typeof entry !== 'object') continue;
		const item = entry as Record<string, unknown>;
		const description = text(item.description, 300);
		const quantity = Number(item.quantity);
		const rate = Number(item.rate);
		if (!description && !quantity && !rate) continue;
		if (!Number.isFinite(quantity) || Math.abs(quantity) > 100_000)
			return { ok: false, error: `Check the quantity for “${description || 'an item'}”.` };
		if (!Number.isInteger(rate) || Math.abs(rate) > 100_000_000)
			return { ok: false, error: `Check the rate for “${description || 'an item'}”.` };
		items.push({ description, quantity: Math.round(quantity * 1000) / 1000, rate });
	}
	if (!items.length) return { ok: false, error: 'Add at least one line item.' };

	let discount: InvoiceDiscount | null = null;
	if (body.discount && typeof body.discount === 'object') {
		const raw = body.discount as Record<string, unknown>;
		const value = Number(raw.value);
		if (raw.kind === 'percent') {
			if (!Number.isFinite(value) || value < 0 || value > 100)
				return { ok: false, error: 'A percentage discount must be between 0 and 100.' };
			if (value > 0) discount = { kind: 'percent', value: Math.round(value * 100) / 100 };
		} else if (raw.kind === 'amount') {
			if (!Number.isInteger(value) || value < 0 || value > 100_000_000)
				return { ok: false, error: 'Check the discount amount.' };
			if (value > 0) discount = { kind: 'amount', value };
		}
	}

	const senderRaw = (body.sender && typeof body.sender === 'object' ? body.sender : {}) as Record<
		string,
		unknown
	>;
	const sender: InvoiceSender = {
		name: text(senderRaw.name, 200),
		address: text(senderRaw.address, 1000),
		phone: text(senderRaw.phone, 60),
		email: text(senderRaw.email, 200)
	};

	const paidAt = day(body.paidAt);
	let paidAmount = 0;
	if (body.paidAmount != null) {
		const value = Number(body.paidAmount);
		if (!Number.isInteger(value) || value < 0)
			return { ok: false, error: 'Check the amount paid.' };
		paidAmount = value;
	} else if (paidAt) {
		// Marked paid with no amount: the whole total.
		paidAmount = invoiceTotal(items, discount);
	}

	const bookingIds: number[] = [];
	for (const value of (Array.isArray(body.bookingIds) ? body.bookingIds.slice(0, 50) : []).map(
		id
	)) {
		if (value !== null && (await getBooking(value))) bookingIds.push(value);
	}
	const billingAddressId = id(body.billingAddressId);
	const style = text(body.style, 40);

	return {
		ok: true,
		input: {
			number: text(body.number, 20),
			bookingIds: [...new Set(bookingIds)].sort((a, b) => a - b),
			billingAddressId:
				billingAddressId && (await getBillingAddress(billingAddressId)) ? billingAddressId : null,
			issueDate,
			dueDate,
			billToName: text(body.billToName, 200),
			billToAddress: text(body.billToAddress, 1000),
			sender,
			paymentDetails: text(body.paymentDetails, 2000),
			notes: text(body.notes, 4000),
			items,
			discount,
			style: hasTheme(style) ? style : getTheme(getInvoiceSettings().style).id,
			paidAt,
			paidAmount,
			draft: body.draft === true,
			imported: false
		}
	};
}

/** “Invoice 25778884.pdf”, matching the file names you've used before. */
export function invoiceFilename(number: string) {
	return `Invoice ${number.replace(/[^\w-]/g, '')}.pdf`;
}
