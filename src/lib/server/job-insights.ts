/**
 * The business side of the analytics page beyond income: how enquiries turn into paid work, how far
 * ahead jobs are booked and when the busy times are, what the work earns per hour, and how much of
 * it comes from clients returning. Money is each job's share of its invoices, as on the rest of the
 * page (drafts count as the fee expected; tentative jobs are left out).
 */
import { all } from './db.js';
import { listBookings } from './bookings.js';
import type { Range } from './insights.js';
import type { Booking } from '#lib/types.js';
import { jobHours } from '#lib/utils.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_MS = 864e5;

function median(values: number[]) {
	if (!values.length) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

const inRange = (day: string, range: Pick<Range, 'from' | 'to'>) =>
	day >= range.from && day <= range.to;

/** A client's name compared loosely, so “Exeter Uni” jobs typed twice the same way match. */
const clientKey = (job: Pick<Booking, 'client' | 'title'>) =>
	(job.client || job.title).trim().toLowerCase().replace(/\s+/g, ' ');

/** The job's share of its invoices, drafts included (the expected fee). */
const jobMoney = (job: Booking) => job.invoices.reduce((sum, invoice) => sum + invoice.share, 0);

/* ----------------------------------------------------------------- enquiries */

/**
 * Enquiries received in the period: how many were read, became jobs, went ahead (confirmed, not
 * cancelled) and were paid for, and how long they took to be opened.
 */
async function enquiryFunnel(range: Range, jobs: Map<number, Booking>) {
	const rows = await all<{ created_at: string; read_at: string | null; booking_id: number | null }>(
		`SELECT created_at, read_at, booking_id FROM enquiries
		 WHERE substr(created_at, 1, 10) BETWEEN ? AND ?`,
		range.from,
		range.to
	);
	const made = rows.filter((row) => row.booking_id !== null && jobs.has(row.booking_id));
	const confirmed = made.filter((row) => jobs.get(row.booking_id!)!.status === 'confirmed');
	const paid = confirmed.filter((row) => {
		const payment = jobs.get(row.booking_id!)!.payment;
		return payment === 'paid' || payment === 'part-paid';
	});
	const hoursToRead = rows
		.filter((row) => row.read_at)
		.map((row) => Math.max(0, (Date.parse(row.read_at!) - Date.parse(row.created_at)) / 36e5));
	const toRead = median(hoursToRead);
	return {
		received: rows.length,
		read: hoursToRead.length,
		jobs: made.length,
		confirmed: confirmed.length,
		paid: paid.length,
		/** Median hours from an enquiry arriving to it being opened in the admin. */
		hoursToRead: toRead === null ? null : Math.round(toRead * 10) / 10,
		/** Money from the jobs the enquiries became. */
		value: confirmed.reduce((sum, row) => sum + jobMoney(jobs.get(row.booking_id!)!), 0)
	};
}

/* ------------------------------------------------------- lead time, seasons */

const LEAD_BUCKETS = [
	{ key: 'week', label: 'Under a week', days: 7 },
	{ key: 'month', label: '1–4 weeks', days: 28 },
	{ key: 'quarter', label: '1–3 months', days: 91 },
	{ key: 'half', label: '3–6 months', days: 182 },
	{ key: 'later', label: 'Over 6 months', days: Infinity }
];

/**
 * How far ahead the period's jobs were booked: from the day the job was added to its date. Jobs
 * added on or after their date (logged afterwards) are left out.
 */
function leadTime(list: Booking[], created: Map<number, string>) {
	const days: number[] = [];
	for (const job of list) {
		const added = created.get(job.id);
		if (!added || !job.startsAt) continue;
		const lead = Math.floor(
			(Date.parse(job.startsAt.slice(0, 10)) - Date.parse(added.slice(0, 10))) / DAY_MS
		);
		if (lead > 0) days.push(lead);
	}
	const counts = LEAD_BUCKETS.map((bucket) => ({ key: bucket.key, label: bucket.label, value: 0 }));
	for (const lead of days) {
		const index = LEAD_BUCKETS.findIndex((bucket) => lead < bucket.days);
		counts[index].value++;
	}
	const middle = median(days);
	return {
		counted: days.length,
		medianDays: middle === null ? null : Math.round(middle),
		buckets: counts
	};
}

/** Jobs by month of the year and by day of the week, across the period. */
function seasonality(list: Booking[]) {
	const months = MONTHS.map((label, index) => ({
		key: String(index + 1),
		label,
		jobs: 0,
		money: 0
	}));
	const weekdays = WEEKDAYS.map((label, index) => ({ key: String(index), label, jobs: 0 }));
	for (const job of list) {
		const day = job.startsAt!.slice(0, 10);
		const date = new Date(`${day}T00:00:00Z`);
		months[date.getUTCMonth()].jobs++;
		months[date.getUTCMonth()].money += jobMoney(job);
		weekdays[(date.getUTCDay() + 6) % 7].jobs++;
	}
	return { months, weekdays };
}

/* ---------------------------------------------------------------- per hour */

/** Earnings per hour, from jobs with an end time and money on them, overall and per client. */
function hourlyRate(list: Booking[]) {
	let money = 0;
	let hours = 0;
	const clients = new Map<string, { label: string; money: number; hours: number }>();
	for (const job of list) {
		const length = jobHours(job.startsAt, job.endsAt);
		const fee = jobMoney(job);
		if (!length || !fee) continue;
		money += fee;
		hours += length;
		const key = clientKey(job);
		const entry = clients.get(key) ?? { label: job.client || job.title, money: 0, hours: 0 };
		entry.money += fee;
		entry.hours += length;
		clients.set(key, entry);
	}
	return {
		/** Pence per hour. */
		rate: hours ? Math.round(money / hours) : null,
		hours: Math.round(hours * 10) / 10,
		jobs: list.filter((job) => jobHours(job.startsAt, job.endsAt) && jobMoney(job)).length,
		byClient: [...clients.entries()]
			.map(([key, entry]) => ({
				key,
				label: entry.label,
				value: Math.round(entry.money / entry.hours),
				note: `${Math.round(entry.hours * 10) / 10} hours`
			}))
			.sort((a, b) => b.value - a.value)
			.slice(0, 8)
	};
}

/* ------------------------------------------------------------ repeat clients */

/**
 * In the period, how many clients were new (their first job) or returning, and the share of the
 * money that came from returning clients. Also each academic year, all time, for the trend.
 */
function repeatClients(range: Range, worked: Booking[]) {
	// Each client's first job date, all time.
	const first = new Map<string, string>();
	for (const job of worked) {
		const key = clientKey(job);
		const day = job.startsAt!.slice(0, 10);
		if (!first.has(key) || day < first.get(key)!) first.set(key, day);
	}

	const tally = (jobs: Booking[], from: string) => {
		const fresh = new Set<string>();
		const back = new Set<string>();
		let money = 0;
		let returningMoney = 0;
		for (const job of jobs) {
			const key = clientKey(job);
			const fee = jobMoney(job);
			money += fee;
			// Returning: they'd worked with you before this period began, or earlier in it.
			const isReturning = first.get(key)! < job.startsAt!.slice(0, 10);
			if (isReturning) returningMoney += fee;
			if (first.get(key)! >= from) fresh.add(key);
			else back.add(key);
		}
		return { fresh, back, money, returningMoney };
	};

	const current = tally(
		worked.filter((job) => inRange(job.startsAt!.slice(0, 10), range)),
		range.from
	);

	// Academic years (September to August), oldest first.
	const years = new Map<number, Booking[]>();
	for (const job of worked) {
		const [y, m] = job.startsAt!.slice(0, 7).split('-').map(Number);
		const start = m >= 9 ? y : y - 1;
		years.set(start, [...(years.get(start) ?? []), job]);
	}
	const byYear = [...years.entries()]
		.sort((a, b) => a[0] - b[0])
		.map(([start, jobs]) => {
			const year = tally(jobs, `${start}-09-01`);
			return {
				key: String(start),
				label: `${start}–${String(start + 1).slice(2)}`,
				new: year.fresh.size,
				returning: year.back.size
			};
		});

	return {
		clients: current.fresh.size + current.back.size,
		new: current.fresh.size,
		returning: current.back.size,
		/** Percentage of the period's money from clients you'd worked with before. */
		returningShare: current.money
			? Math.round((current.returningMoney / current.money) * 1000) / 10
			: null,
		byYear
	};
}

/** Everything on the analytics page about enquiries and jobs, for the period. */
export async function jobInsights(range: Range) {
	const bookings = await listBookings();
	const jobs = new Map(bookings.map((job) => [job.id, job]));
	const created = new Map(
		(await all<{ id: number; created_at: string }>('SELECT id, created_at FROM bookings')).map(
			(row) => [row.id, row.created_at]
		)
	);
	// Confirmed, dated jobs: the work that went ahead.
	const worked = bookings.filter((job) => job.status === 'confirmed' && job.startsAt);
	const inPeriod = worked.filter((job) => inRange(job.startsAt!.slice(0, 10), range));
	return {
		enquiries: await enquiryFunnel(range, jobs),
		leadTime: leadTime(inPeriod, created),
		seasonality: seasonality(inPeriod),
		hourly: hourlyRate(inPeriod),
		clients: repeatClients(range, worked)
	};
}
