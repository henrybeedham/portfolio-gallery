/** Small builders shared by the unit tests. Each test file has its own database (setup.ts). */
import path from 'node:path';
import type { Cookies } from '@sveltejs/kit';
import { createAlbum, getAlbumById, type Album, type AlbumInput } from '#lib/server/albums.js';
import { createBooking, getBooking, type BookingInput } from '#lib/server/bookings.js';
import { paths } from '#lib/server/config.js';
import { insert, run } from '#lib/server/db.js';
import { createInvoice, getInvoice, type InvoiceInput } from '#lib/server/invoices.js';
import { invoiceTotal } from '#lib/money.js';
import { addPhoto, detectMedia } from '#lib/server/photos.js';
import { writePhoto, type PhotoOptions } from '../fixtures/images.js';

/** An in-memory stand-in for SvelteKit's cookies, enough for the auth helpers. */
export function fakeCookies(initial: Record<string, string> = {}) {
	const jar = new Map(Object.entries(initial));
	const cookies = {
		get: (name: string) => jar.get(name),
		getAll: () => [...jar].map(([name, value]) => ({ name, value })),
		set: (name: string, value: string) => void jar.set(name, value),
		delete: (name: string) => void jar.delete(name),
		serialize: () => ''
	} as unknown as Cookies;
	return { cookies, jar };
}

export const httpsUrl = new URL('https://photos.example.com/');

let slugCounter = 0;

export function albumInput(overrides: Partial<AlbumInput> = {}): AlbumInput {
	slugCounter++;
	return {
		title: `Album ${slugCounter}`,
		slug: `album-${slugCounter}`,
		description: '',
		albumDate: null,
		isPublic: true,
		showOnHome: false,
		passwordHash: null,
		expiresAt: null,
		theme: null,
		scheme: null,
		layout: 'grid',
		sortOrder: 'oldest',
		sectionsCollapsed: false,
		...overrides
	};
}

export async function makeAlbum(overrides: Partial<AlbumInput> = {}): Promise<Album> {
	return (await getAlbumById(await createAlbum(albumInput(overrides))))!;
}

let keyCounter = 0;

/** A photo row without any files behind it, for tests about ordering and counting. */
export async function insertPhotoRow(
	albumId: number,
	fields: { takenAt?: string | null; sectionId?: number | null; name?: string } = {}
): Promise<number> {
	keyCounter++;
	return await insert(
		`INSERT INTO photos (album_id, key, ext, original_name, mime, size, width, height, taken_at, section_id)
		 VALUES (?, ?, 'jpg', ?, 'image/jpeg', 1000, 600, 400, ?, ?)`,
		albumId,
		`k${String(keyCounter).padStart(15, '0')}`,
		fields.name ?? `photo-${keyCounter}.jpg`,
		fields.takenAt ?? null,
		fields.sectionId ?? null
	);
}

/** Uploads a real (generated) photo to an album, as the upload endpoint does. */
export async function uploadPhoto(albumId: number, name = 'photo.jpg', options: PhotoOptions = {}) {
	const safe = name.replace(/[^\w.-]/g, '_');
	const file = await writePhoto(path.join(paths.tmp, 'fixtures'), `${Date.now()}-${safe}`, options);
	const type = await detectMedia(file);
	if (!type) throw new Error('The generated photo was not recognised');
	return addPhoto(albumId, file, name, type);
}

export function bookingInput(overrides: Partial<BookingInput> = {}): BookingInput {
	return {
		title: 'Spring Ball',
		client: 'Example Client',
		billingAddressId: null,
		location: 'Town Hall',
		startsAt: '2026-03-14T18:00',
		endsAt: '2026-03-14T23:00',
		status: 'confirmed',
		delivered: false,
		notes: '',
		...overrides
	};
}

export async function makeBooking(overrides: Partial<BookingInput> = {}) {
	return (await getBooking(await createBooking(bookingInput(overrides))))!;
}

let invoiceCounter = 10_000_000;

export function invoiceInput(overrides: Partial<InvoiceInput> = {}): InvoiceInput {
	invoiceCounter++;
	const input: InvoiceInput = {
		number: String(invoiceCounter),
		bookingIds: [],
		billingAddressId: null,
		issueDate: '2026-03-15',
		dueDate: '2026-04-14',
		billToName: 'Example Client',
		billToAddress: '1 High Street',
		sender: { name: 'Photographer', address: '', phone: '', email: '' },
		paymentDetails: '',
		notes: '',
		items: [{ description: 'Photography', quantity: 1, rate: 10_000 }],
		discount: null,
		style: 'paper',
		paidAt: null,
		paidAmount: 0,
		draft: false,
		imported: false,
		...overrides
	};
	// Marked paid with no amount: the whole total, as parseInvoice does.
	if (input.paidAt && !input.paidAmount)
		input.paidAmount = invoiceTotal(input.items, input.discount);
	return input;
}

export async function makeInvoice(overrides: Partial<InvoiceInput> = {}) {
	return (await getInvoice(await createInvoice(invoiceInput(overrides))))!;
}
