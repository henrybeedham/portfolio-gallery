import { error } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/guard.js';
import {
	deleteInvoice,
	getInvoice,
	issueInvoice,
	parseInvoice,
	setInvoicePayment,
	updateInvoice
} from '#lib/server/invoices.js';
import { isIsoDay, todayIso } from '#lib/utils.js';
import type { RequestHandler } from './$types';

async function requireInvoice(id: string) {
	const invoice = await getInvoice(Number(id));
	if (!invoice) error(404, 'Invoice not found');
	return invoice;
}

export const POST: RequestHandler = async ({ request, params, locals }) => {
	requireAdmin(locals);
	const invoice = await requireInvoice(params.id);
	const body = await request.json().catch(() => null);
	if (!body || typeof body.action !== 'string') error(400, 'Missing action');

	switch (body.action) {
		case 'save': {
			const result = await parseInvoice(body.invoice);
			if (!result.ok) error(400, result.error);
			await updateInvoice(invoice.id, { ...result.input, number: invoice.number });
			return Response.json({ ok: true });
		}
		case 'issue': {
			if (!invoice.draft) error(400, 'This invoice has already been issued.');
			return Response.json({ ok: true, ...(await issueInvoice(invoice)) });
		}
		case 'set-paid': {
			if (invoice.draft) error(400, 'Issue the invoice before marking it paid.');
			if (body.paid === false) {
				await setInvoicePayment(invoice.id, null, 0);
				return Response.json({ ok: true, paidAt: null, paidAmount: 0 });
			}
			const paidAt = typeof body.date === 'string' && isIsoDay(body.date) ? body.date : todayIso();
			// No amount means the whole total; less than it records a part payment.
			const paidAmount = body.amount == null ? invoice.total : Number(body.amount);
			if (!Number.isInteger(paidAmount) || paidAmount < 0 || paidAmount > invoice.total)
				error(400, 'Check the amount paid.');
			await setInvoicePayment(invoice.id, paidAt, paidAmount);
			return Response.json({ ok: true, paidAt, paidAmount });
		}
		default:
			error(400, 'Unknown action');
	}
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	requireAdmin(locals);
	const invoice = await requireInvoice(params.id);
	await deleteInvoice(invoice.id);
	return Response.json({ ok: true });
};
