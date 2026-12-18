import { requireAdmin } from '#lib/server/guard.js';
import { listInvoices } from '#lib/server/invoices.js';
import { todayIso } from '#lib/utils.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, depends }) => {
	requireAdmin(locals);
	depends('admin:invoices');
	const invoices = await listInvoices();
	const year = todayIso().slice(0, 4);
	const sum = (list: typeof invoices) => list.reduce((total, invoice) => total + invoice.total, 0);
	// Part-paid invoices still owe their remainder, so they count as unpaid.
	const unpaid = invoices.filter(
		(invoice) =>
			invoice.state === 'unpaid' || invoice.state === 'overdue' || invoice.state === 'part-paid'
	);
	const outstanding = unpaid.reduce(
		(total, invoice) => total + Math.max(invoice.total - invoice.paidAmount, 0),
		0
	);
	const drafts = invoices.filter((invoice) => invoice.state === 'draft');
	const overdue = invoices.filter((invoice) => invoice.state === 'overdue');
	const paidThisYear = invoices.filter(
		(invoice) => invoice.state === 'paid' && invoice.paidAt?.startsWith(year)
	);
	return {
		invoices,
		stats: {
			outstanding,
			unpaidCount: unpaid.length,
			overdue: sum(overdue),
			overdueCount: overdue.length,
			paidThisYear: sum(paidThisYear),
			paidThisYearCount: paidThisYear.length,
			drafted: sum(drafts),
			draftCount: drafts.length,
			year
		}
	};
};
