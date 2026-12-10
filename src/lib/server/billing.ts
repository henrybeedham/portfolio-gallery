/** Saved billing addresses and the defaults used for new invoices. */
import { all, get, insert, run } from './db.js';
import { saveSetting, setting } from './snapshot.js';
import { mergeInvoiceSettings } from './invoice-defaults.js';
import type { BillingAddress, InvoiceSettings } from '#lib/types.js';

let cache: { from: string | undefined; settings: InvoiceSettings } | undefined;

export function getInvoiceSettings(): InvoiceSettings {
	const raw = setting('invoicing');
	if (!cache || cache.from !== raw) cache = { from: raw, settings: mergeInvoiceSettings(raw) };
	return cache.settings;
}

export async function updateInvoiceSettings(
	patch: Partial<InvoiceSettings>
): Promise<InvoiceSettings> {
	const next = { ...getInvoiceSettings(), ...patch };
	await saveSetting('invoicing', JSON.stringify(next));
	return getInvoiceSettings();
}

export function listBillingAddresses(): Promise<BillingAddress[]> {
	return all<BillingAddress>(
		'SELECT id, label, organisation, address FROM billing_addresses ORDER BY position, id'
	);
}

export async function getBillingAddress(
	id: number | null | undefined
): Promise<BillingAddress | undefined> {
	if (!id) return undefined;
	return get<BillingAddress>(
		'SELECT id, label, organisation, address FROM billing_addresses WHERE id = ?',
		id
	);
}

type BillingAddressInput = Omit<BillingAddress, 'id'>;

export async function createBillingAddress(input: BillingAddressInput): Promise<number> {
	const next = (await get<{ n: number }>(
		'SELECT COALESCE(MAX(position), 0) + 1 AS n FROM billing_addresses'
	))!;
	return insert(
		'INSERT INTO billing_addresses (label, organisation, address, position) VALUES (?, ?, ?, ?)',
		input.label,
		input.organisation,
		input.address,
		next.n
	);
}

export async function updateBillingAddress(id: number, input: BillingAddressInput) {
	await run(
		'UPDATE billing_addresses SET label = ?, organisation = ?, address = ? WHERE id = ?',
		input.label,
		input.organisation,
		input.address,
		id
	);
}

/** Jobs and invoices keep their own copy of the address, so deleting one never changes them. */
export async function deleteBillingAddress(id: number) {
	await run('DELETE FROM billing_addresses WHERE id = ?', id);
}

/** The organisation and address lines, as printed under the client's name. */
export function billingAddressText(address: Pick<BillingAddress, 'organisation' | 'address'>) {
	return [address.organisation, address.address].filter((part) => part.trim()).join('\n');
}
