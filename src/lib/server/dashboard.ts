/**
 * What the admin dashboard shows: what needs doing, what's coming up, money and gallery activity.
 * Jobs and money are left out when their features are off (Settings → Features).
 */
import { all, get } from './db.js';
import { getStats, listAdminAlbums } from './albums.js';
import { unopenedGalleries } from './audience.js';
import { listBookings } from './bookings.js';
import { listInvoices } from './invoices.js';
import { leadsToFollowUp } from './leads.js';
import { getSettings } from './settings.js';
import { taxYearLabel, taxYearOf } from './tax-year.js';
import { addDays, todayIso } from '#lib/utils.js';

/** How far ahead “Coming up” looks. */
const AHEAD_DAYS = 14;

interface Activity {
	views: number;
	photoDownloads: number;
	albumDownloads: number;
}

async function activityBetween(from: string, to: string): Promise<Activity> {
	return (await get<Activity>(
		`SELECT COALESCE(SUM(views), 0) AS views, COALESCE(SUM(photo_downloads), 0) AS "photoDownloads",
			COALESCE(SUM(album_downloads), 0) AS "albumDownloads"
		 FROM album_daily_stats WHERE day BETWEEN ? AND ?`,
		from,
		to
	))!;
}

/** The most viewed and downloaded galleries between two days. */
function topAlbums(from: string, to: string) {
	return all<{ id: number; title: string; slug: string } & Activity>(
		`SELECT a.id, a.title, a.slug, SUM(s.views) AS views, SUM(s.photo_downloads) AS "photoDownloads",
			SUM(s.album_downloads) AS "albumDownloads"
		 FROM album_daily_stats s JOIN albums a ON a.id = s.album_id
		 WHERE s.day BETWEEN ? AND ?
		 GROUP BY a.id
		 ORDER BY SUM(s.views) + SUM(s.photo_downloads) + SUM(s.album_downloads) DESC, a.title
		 LIMIT 5`,
		from,
		to
	);
}

export async function dashboard() {
	const today = todayIso();
	const features = getSettings().features;
	// Gallery activity: this week (the last 7 days, today included) against the week before.
	const weekFrom = addDays(today, -6);
	// Asked for together: on serverless hosting each wait is a trip to the database.
	const [bookings, invoices, top, unopened, week, previousWeek, albums, totals, followUps] =
		await Promise.all([
			features.jobs ? listBookings() : [],
			features.invoices ? listInvoices() : [],
			topAlbums(weekFrom, today),
			unopenedGalleries(),
			activityBetween(weekFrom, today),
			activityBetween(addDays(today, -13), addDays(today, -7)),
			listAdminAlbums(),
			getStats(),
			features.leads ? leadsToFollowUp(today) : []
		]);
	const confirmed = bookings.filter((b) => b.status === 'confirmed');
	const confirmedPast = confirmed.filter((b) => !b.upcoming);

	const sum = (list: typeof invoices) => list.reduce((total, invoice) => total + invoice.total, 0);
	// Part-paid invoices still owe their remainder, so they count as outstanding.
	const unpaid = invoices.filter(
		(i) => i.state === 'unpaid' || i.state === 'overdue' || i.state === 'part-paid'
	);
	const outstanding = unpaid.reduce((total, i) => total + Math.max(i.total - i.paidAmount, 0), 0);
	const overdue = invoices.filter((i) => i.state === 'overdue');
	const month = today.slice(0, 7);
	const paidThisMonth = invoices.filter((i) => i.state === 'paid' && i.paidAt?.startsWith(month));
	const taxYear = taxYearOf(today);
	const paidThisTaxYear = invoices.filter(
		(i) => i.state === 'paid' && i.paidAt && taxYearOf(i.paidAt) === taxYear
	);

	const upcoming = bookings.filter((b) => b.status !== 'cancelled' && b.upcoming && b.startsAt);
	const horizon = addDays(today, AHEAD_DAYS);
	const comingUp = upcoming.filter((b) => b.startsAt!.slice(0, 10) <= horizon);

	return {
		attention: {
			overdue,
			deliver: confirmedPast.filter((b) => !b.delivered),
			// Upcoming jobs too: invoices often go out before the shoot. Matches the jobs list's filter.
			invoice: features.invoices
				? confirmed.filter((b) => b.payment === 'not-invoiced' || b.payment === 'draft')
				: [],
			// Delivered a few days ago and nobody has opened them: worth checking the link arrived.
			unopened,
			// Written to a week ago (or by the day chosen) without a reply.
			followUps
		},
		comingUp,
		aheadDays: AHEAD_DAYS,
		// When nothing is booked in the next fortnight, the next job after it.
		nextAfter: comingUp.length ? null : (upcoming[0] ?? null),
		money: {
			outstanding,
			unpaidCount: unpaid.length,
			overdue: sum(overdue),
			overdueCount: overdue.length,
			paidThisMonth: sum(paidThisMonth),
			paidThisMonthCount: paidThisMonth.length,
			paidThisTaxYear: sum(paidThisTaxYear),
			paidThisTaxYearCount: paidThisTaxYear.length,
			taxYear: taxYearLabel(taxYear)
		},
		activity: {
			week,
			previousWeek,
			top,
			recent: albums.slice(0, 4),
			totals
		}
	};
}
