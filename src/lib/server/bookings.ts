/**
 * Photography jobs. They're called “jobs” in the admin; the code says “bookings” because jobs.ts
 * already means background maintenance tasks. A job holds no money: fees and payments live on its
 * invoices, and drafts hold the fee you expect before you send anything.
 */
import type { ClashJob } from '#lib/job-clash.js';
import { deliverJobsForAlbum } from './delivery.js';
import { all, get, placeholders, run, insert } from './db.js';
import type {
	AlbumRef,
	Booking,
	BookingStatus,
	InvoiceRef,
	InvoiceState,
	JobRef,
	PaymentState
} from '#lib/types.js';
import { todayIso } from '#lib/utils.js';

interface BookingRow {
	id: number;
	title: string;
	client: string;
	billing_address_id: number | null;
	billing_label: string | null;
	location: string;
	starts_at: string | null;
	ends_at: string | null;
	status: string;
	delivered: number;
	notes: string;
}

const SELECT = `
	SELECT b.*, ba.label AS billing_label
	FROM bookings b
	LEFT JOIN billing_addresses ba ON ba.id = b.billing_address_id
`;

export function invoiceState(
	invoice: {
		draft: boolean;
		paidAt: string | null;
		paidAmount: number;
		total: number;
		dueDate: string | null;
	},
	today = todayIso()
): InvoiceState {
	if (invoice.draft) return 'draft';
	if (invoice.paidAt && invoice.paidAmount >= invoice.total) return 'paid';
	if (invoice.paidAmount > 0) return 'part-paid';
	if (invoice.dueDate && invoice.dueDate < today) return 'overdue';
	return 'unpaid';
}

/** From the issued invoices; drafts only count when there's nothing else. */
function paymentState(invoices: InvoiceRef[]): PaymentState {
	const issued = invoices.filter((invoice) => invoice.state !== 'draft');
	if (issued.length) {
		if (issued.every((invoice) => invoice.state === 'paid')) return 'paid';
		const some = issued.some(
			(invoice) => invoice.state === 'paid' || invoice.state === 'part-paid'
		);
		if (some) return 'part-paid';
		return issued.some((invoice) => invoice.state === 'overdue') ? 'overdue' : 'unpaid';
	}
	return invoices.length ? 'draft' : 'not-invoiced';
}

/** Current local time as YYYY-MM-DDTHH:mm, comparable with starts_at. */
function nowLocal() {
	const now = new Date();
	return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/**
 * Splits an invoice evenly between its jobs, to the penny, so a shared invoice only counts once.
 * A cancelled job takes no share unless all of the invoice's jobs are cancelled.
 */
function invoiceShares(total: number, jobs: { id: number; status: string }[]) {
	const active = jobs.filter((job) => job.status !== 'cancelled');
	const sharers = active.length ? active : jobs;
	const base = Math.trunc(total / sharers.length);
	const remainder = total - base * sharers.length;
	return new Map(
		sharers.map((job, i) => [job.id, base + (i < Math.abs(remainder) ? Math.sign(remainder) : 0)])
	);
}

async function hydrate(rows: BookingRow[]): Promise<Booking[]> {
	if (!rows.length) return [];
	const ids = rows.map((row) => row.id);
	const today = todayIso();
	const now = nowLocal();

	const invoiceRows = await all<{
		id: number;
		number: string;
		total: number;
		paid_at: string | null;
		paid_amount: number;
		due_date: string | null;
		draft: number;
		imported: number;
	}>(
		`SELECT id, number, total, paid_at, paid_amount, due_date, draft, imported FROM invoices
		 WHERE id IN (SELECT invoice_id FROM invoice_bookings WHERE booking_id IN (${placeholders(ids.length)}))
		 ORDER BY draft, issue_date, id`,
		...ids
	);

	// Every job on those invoices, including ones outside `rows`, so shares don't depend on the query.
	const links = new Map<number, (JobRef & { status: string })[]>();
	for (const link of await all<JobRef & { invoice_id: number; status: string }>(
		`SELECT l.invoice_id, b.id, b.title, b.status
		 FROM invoice_bookings l JOIN bookings b ON b.id = l.booking_id
		 WHERE l.invoice_id IN (${placeholders(invoiceRows.length)})
		 ORDER BY b.starts_at NULLS FIRST, b.id`,
		...invoiceRows.map((invoice) => invoice.id)
	)) {
		const job = { id: link.id, title: link.title, status: link.status };
		links.set(link.invoice_id, [...(links.get(link.invoice_id) ?? []), job]);
	}

	const wanted = new Set(ids);
	const invoices = new Map<number, InvoiceRef[]>();
	for (const invoice of invoiceRows) {
		const jobs = links.get(invoice.id) ?? [];
		const shares = invoiceShares(invoice.total, jobs);
		const ref = {
			id: invoice.id,
			number: invoice.number,
			total: invoice.total,
			paidAt: invoice.paid_at,
			paidAmount: invoice.paid_amount,
			dueDate: invoice.due_date,
			state: invoiceState(
				{
					draft: !!invoice.draft,
					paidAt: invoice.paid_at,
					paidAmount: invoice.paid_amount,
					total: invoice.total,
					dueDate: invoice.due_date
				},
				today
			),
			imported: !!invoice.imported
		};
		for (const job of jobs) {
			if (!wanted.has(job.id)) continue;
			const sharedWith = jobs
				.filter((other) => other.id !== job.id)
				.map(({ id, title }) => ({ id, title }));
			const own = { ...ref, share: shares.get(job.id) ?? 0, sharedWith };
			invoices.set(job.id, [...(invoices.get(job.id) ?? []), own]);
		}
	}

	const albums = new Map<number, AlbumRef[]>();
	for (const album of await all<AlbumRef & { booking_id: number }>(
		`SELECT ba.booking_id, a.id, a.title, a.slug FROM booking_albums ba
		 JOIN albums a ON a.id = ba.album_id
		 WHERE ba.booking_id IN (${placeholders(ids.length)}) ORDER BY a.created_at`,
		...ids
	)) {
		const ref = { id: album.id, title: album.title, slug: album.slug };
		albums.set(album.booking_id, [...(albums.get(album.booking_id) ?? []), ref]);
	}

	return rows.map((row) => {
		const own = invoices.get(row.id) ?? [];
		const status = (['confirmed', 'tentative', 'cancelled'] as const).includes(
			row.status as BookingStatus
		)
			? (row.status as BookingStatus)
			: 'confirmed';
		return {
			id: row.id,
			title: row.title,
			client: row.client,
			billingAddressId: row.billing_address_id,
			billingLabel: row.billing_label,
			location: row.location,
			startsAt: row.starts_at,
			endsAt: row.ends_at,
			status,
			delivered: !!row.delivered,
			notes: row.notes,
			total: own.reduce((sum, invoice) => sum + invoice.share, 0),
			invoices: own,
			albums: albums.get(row.id) ?? [],
			payment: paymentState(own),
			upcoming: !row.starts_at || row.starts_at >= (row.starts_at.length > 10 ? now : today)
		};
	});
}

/** In date order, earliest first; undated jobs last. */
export async function listBookings(): Promise<Booking[]> {
	return (await hydrate(await all<BookingRow>(SELECT))).sort((a, b) =>
		(a.startsAt ?? '9999').localeCompare(b.startsAt ?? '9999')
	);
}

export async function getBooking(id: number): Promise<Booking | undefined> {
	return (await hydrate(await all<BookingRow>(`${SELECT} WHERE b.id = ?`, id)))[0];
}

export async function bookingsForAlbum(albumId: number): Promise<Booking[]> {
	return hydrate(
		await all<BookingRow>(
			`${SELECT} WHERE b.id IN (SELECT booking_id FROM booking_albums WHERE album_id = ?)`,
			albumId
		)
	);
}

export interface BookingInput {
	title: string;
	client: string;
	billingAddressId: number | null;
	location: string;
	startsAt: string | null;
	endsAt: string | null;
	status: BookingStatus;
	delivered: boolean;
	notes: string;
}

export async function createBooking(input: BookingInput): Promise<number> {
	return await insert(
		`INSERT INTO bookings (title, client, billing_address_id, location, starts_at, ends_at, status,
			delivered, notes)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		input.title,
		input.client,
		input.billingAddressId,
		input.location,
		input.startsAt,
		input.endsAt,
		input.status,
		input.delivered,
		input.notes
	);
}

export async function updateBooking(id: number, input: BookingInput) {
	await run(
		`UPDATE bookings SET title = ?, client = ?, billing_address_id = ?, location = ?, starts_at = ?,
			ends_at = ?, status = ?, delivered = ?, notes = ?,
			updated_at = iso_now()
		 WHERE id = ?`,
		input.title,
		input.client,
		input.billingAddressId,
		input.location,
		input.startsAt,
		input.endsAt,
		input.status,
		input.delivered,
		input.notes,
		id
	);
}

export type BookingFlag = 'delivered';

export async function setBookingFlag(id: number, flag: BookingFlag, value: boolean) {
	const column = { delivered: 'delivered' }[flag];
	await run(`UPDATE bookings SET ${column} = ?, updated_at = iso_now() WHERE id = ?`, value, id);
}

/** Invoices stay, unlinked from the job. */
export async function deleteBooking(id: number) {
	await run('DELETE FROM bookings WHERE id = ?', id);
}

export async function linkAlbum(bookingId: number, albumId: number) {
	await run(
		'INSERT INTO booking_albums (booking_id, album_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
		bookingId,
		albumId
	);
	await deliverJobsForAlbum(albumId);
}

export async function unlinkAlbum(bookingId: number, albumId: number) {
	await run('DELETE FROM booking_albums WHERE booking_id = ? AND album_id = ?', bookingId, albumId);
}

export async function linkInvoice(bookingId: number, invoiceId: number) {
	await run(
		'INSERT INTO invoice_bookings (invoice_id, booking_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
		invoiceId,
		bookingId
	);
}

export async function unlinkInvoice(bookingId: number, invoiceId: number) {
	await run(
		'DELETE FROM invoice_bookings WHERE invoice_id = ? AND booking_id = ?',
		invoiceId,
		bookingId
	);
}

/** Every album, newest first, for the “link an album” pickers. */
export async function albumOptions(): Promise<AlbumRef[]> {
	return all<AlbumRef>('SELECT id, title, slug FROM albums ORDER BY created_at DESC, id DESC');
}

/** Jobs for the invoice editor's picker: upcoming first, then past jobs, most recent first. */
export async function bookingOptions() {
	const bookings = await listBookings();
	const upcoming = bookings.filter((booking) => booking.upcoming);
	const past = bookings.filter((booking) => !booking.upcoming).reverse();
	return [...upcoming, ...past].map((booking) => ({
		id: booking.id,
		title: booking.title,
		client: booking.client,
		billingAddressId: booking.billingAddressId,
		startsAt: booking.startsAt,
		endsAt: booking.endsAt,
		status: booking.status
	}));
}

/** Every dated, non-cancelled job, for the clash warnings on the job form. */
export async function clashCandidates(): Promise<ClashJob[]> {
	return (
		await all<{
			id: number;
			title: string;
			starts_at: string;
			ends_at: string | null;
			status: BookingStatus;
		}>(
			"SELECT id, title, starts_at, ends_at, status FROM bookings WHERE starts_at IS NOT NULL AND status != 'cancelled'"
		)
	).map((row) => ({
		id: row.id,
		title: row.title,
		startsAt: row.starts_at,
		endsAt: row.ends_at,
		status: row.status
	}));
}

/**
 * Clients you've billed before, with the address used most recently, so typing a client's name
 * can fill in their saved address automatically.
 */
export async function clientSuggestions(): Promise<
	{ client: string; billingAddressId: number | null }[]
> {
	const rows = await all<{ client: string; billing_address_id: number | null; at: string }>(
		`SELECT client, billing_address_id, updated_at AS at FROM bookings WHERE client != ''
		 UNION ALL
		 SELECT bill_to_name, billing_address_id, updated_at FROM invoices WHERE bill_to_name != ''
		 ORDER BY at DESC`
	);
	const seen = new Map<string, { client: string; billingAddressId: number | null }>();
	for (const row of rows) {
		const key = row.client.trim().toLowerCase();
		if (!seen.has(key)) {
			seen.set(key, { client: row.client.trim(), billingAddressId: row.billing_address_id });
		}
	}
	return [...seen.values()].sort((a, b) => a.client.localeCompare(b.client));
}

export async function bookingStats(list?: Booking[]) {
	const bookings = list ?? (await listBookings());
	const active = bookings.filter((booking) => booking.status === 'confirmed');
	const sum = async (select: string, where: string) =>
		(await get<{ total: number }>(
			`SELECT COALESCE(${select}, 0) AS total FROM invoices WHERE ${where}`
		))!.total;
	return {
		upcoming: active.filter((booking) => booking.upcoming).length,
		toDeliver: active.filter((booking) => !booking.delivered && !booking.upcoming).length,
		// Nothing sent yet: no invoices, or only drafts.
		toInvoice: active.filter(
			(booking) => booking.payment === 'not-invoiced' || booking.payment === 'draft'
		).length,
		// What's still owed on issued invoices, part payments counted.
		outstanding: await sum('SUM(GREATEST(total - paid_amount, 0))', 'draft = 0'),
		paid: await sum('SUM(paid_amount)', 'paid_at IS NOT NULL')
	};
}
