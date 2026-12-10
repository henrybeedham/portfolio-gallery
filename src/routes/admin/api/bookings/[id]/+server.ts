import { error } from '@sveltejs/kit';
import { getAlbumById } from '#lib/server/albums.js';
import {
	deleteBooking,
	getBooking,
	linkAlbum,
	linkInvoice,
	setBookingFlag,
	unlinkAlbum,
	unlinkInvoice,
	type BookingFlag
} from '#lib/server/bookings.js';
import { requireAdmin } from '#lib/server/guard.js';
import { getInvoice, recordExternalInvoice } from '#lib/server/invoices.js';
import type { RequestHandler } from './$types';

async function requireBooking(id: string) {
	const booking = await getBooking(Number(id));
	if (!booking) error(404, 'Job not found');
	return booking;
}

const FLAGS: BookingFlag[] = ['delivered'];

export const POST: RequestHandler = async ({ request, params, locals }) => {
	requireAdmin(locals);
	const booking = await requireBooking(params.id);
	const body = await request.json().catch(() => null);
	if (!body || typeof body.action !== 'string') error(400, 'Missing action');

	switch (body.action) {
		case 'set-flag': {
			if (!FLAGS.includes(body.flag)) error(400, 'Unknown flag');
			await setBookingFlag(booking.id, body.flag, !!body.value);
			return Response.json({ ok: true });
		}
		case 'link-album':
		case 'unlink-album': {
			const album = await getAlbumById(Number(body.albumId));
			if (!album) error(404, 'Album not found');
			if (body.action === 'link-album') await linkAlbum(booking.id, album.id);
			else await unlinkAlbum(booking.id, album.id);
			return Response.json({ ok: true });
		}
		case 'link-invoice':
		case 'unlink-invoice': {
			const invoice = await getInvoice(Number(body.invoiceId));
			if (!invoice) error(404, 'Invoice not found');
			if (body.action === 'link-invoice') await linkInvoice(booking.id, invoice.id);
			else await unlinkInvoice(booking.id, invoice.id);
			return Response.json({ ok: true });
		}
		case 'record-external-invoice': {
			const problem = await recordExternalInvoice(booking, body);
			if (problem) error(400, problem);
			return Response.json({ ok: true });
		}
		default:
			error(400, 'Unknown action');
	}
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	requireAdmin(locals);
	const booking = await requireBooking(params.id);
	await deleteBooking(booking.id);
	return Response.json({ ok: true });
};
