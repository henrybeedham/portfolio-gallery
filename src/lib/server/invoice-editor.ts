import { getInvoiceSettings, listBillingAddresses } from './billing.js';
import { bookingOptions, clientSuggestions } from './bookings.js';
import { featureOn } from './settings.js';
import { themeSummaries } from './themes.js';

/** The lists the invoice editor's pickers need. */
export async function editorOptions() {
	return {
		addresses: await listBillingAddresses(),
		jobs: featureOn('jobs') ? await bookingOptions() : [],
		clients: await clientSuggestions(),
		themes: themeSummaries(),
		invoiceSettings: getInvoiceSettings()
	};
}
