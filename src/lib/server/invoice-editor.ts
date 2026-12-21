import { getInvoiceSettings, listBillingAddresses } from './billing.js';
import { bookingOptions, clientSuggestions } from './bookings.js';
import { featureOn } from './settings.js';
import { themeSummaries } from './themes.js';

/** The lists the invoice editor's pickers need. */
export async function editorOptions() {
	const [addresses, jobs, clients] = await Promise.all([
		listBillingAddresses(),
		featureOn('jobs') ? bookingOptions() : [],
		clientSuggestions()
	]);
	return {
		addresses,
		jobs,
		clients,
		themes: themeSummaries(),
		invoiceSettings: getInvoiceSettings()
	};
}
