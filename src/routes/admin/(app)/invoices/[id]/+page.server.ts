import { error } from '@sveltejs/kit';
import { getBooking } from '#lib/server/bookings.js';
import { requireAdmin } from '#lib/server/guard.js';
import { editorOptions } from '#lib/server/invoice-editor.js';
import { getInvoice } from '#lib/server/invoices.js';
import { invoiceState } from '#lib/server/bookings.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals, depends }) => {
	requireAdmin(locals);
	depends('admin:invoice');
	const invoice = await getInvoice(Number(params.id));
	if (!invoice) error(404, 'Invoice not found');
	const linked = (await Promise.all(invoice.bookingIds.map((id) => getBooking(id))))
		.filter((job) => !!job)
		.map(({ id, title, startsAt }) => ({ id, title, startsAt }));
	return {
		invoice,
		state: invoiceState(invoice),
		linked,
		...(await editorOptions())
	};
};
