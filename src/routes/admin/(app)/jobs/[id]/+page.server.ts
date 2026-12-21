import { error, fail } from '@sveltejs/kit';
import { listBillingAddresses } from '#lib/server/billing.js';
import { parseBookingForm } from '#lib/server/booking-form.js';
import {
	albumOptions,
	clashCandidates,
	clientSuggestions,
	getBooking,
	updateBooking
} from '#lib/server/bookings.js';
import { requireAdmin } from '#lib/server/guard.js';
import { listInvoices } from '#lib/server/invoices.js';
import { featureOn } from '#lib/server/settings.js';
import type { Actions, PageServerLoad } from './$types';

async function requireBooking(id: string) {
	const booking = await getBooking(Number(id));
	if (!booking) error(404, 'Job not found');
	return booking;
}

export const load: PageServerLoad = async ({ params, locals, depends }) => {
	requireAdmin(locals);
	depends('admin:booking');
	const [booking, addresses, clients, others, albums, invoices] = await Promise.all([
		requireBooking(params.id),
		listBillingAddresses(),
		clientSuggestions(),
		clashCandidates(),
		albumOptions(),
		featureOn('invoices') ? listInvoices() : []
	]);
	return {
		booking,
		addresses,
		clients,
		others,
		albums,
		invoices: invoices.map(({ id, number, billToName, total }) => ({
			id,
			number,
			billToName,
			total
		})),
		initial: {
			title: booking.title,
			client: booking.client,
			billingAddressId: booking.billingAddressId,
			location: booking.location,
			date: booking.startsAt?.slice(0, 10) ?? '',
			time: booking.startsAt?.slice(11, 16) ?? '',
			endTime: booking.endsAt?.slice(11, 16) ?? '',
			status: booking.status,
			delivered: booking.delivered,
			notes: booking.notes
		}
	};
};

export const actions: Actions = {
	save: async ({ request, params, locals }) => {
		requireAdmin(locals);
		const booking = await requireBooking(params.id);
		const result = await parseBookingForm(await request.formData());
		if (!result.ok) return fail(400, { error: result.error, field: result.field ?? null });
		await updateBooking(booking.id, result.input);
		return { saved: true };
	}
};
