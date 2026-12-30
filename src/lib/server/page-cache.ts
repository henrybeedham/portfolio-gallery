/**
 * Public pages kept in memory on a server (Docker), where there's no CDN to do it (cdn.ts): a page
 * that's the same for every visitor is rendered and compressed once, then sent as it is.
 *
 * Nothing has to remember to clear it. Every write to the database does (`pagesChanged`, from db.ts),
 * apart from ones known not to show on public pages, like view counts. So does reloading the
 * configuration (snapshot.ts).
 */
const MAX_BYTES = 32 * 1024 * 1024;
const MAX_PAGE_BYTES = 2 * 1024 * 1024;

interface Page {
	body: Uint8Array<ArrayBuffer>;
	headers: [string, string][];
	until: number;
}

/** Least recently used first. */
const pages = new Map<string, Page>();
let bytes = 0;
let generation = 0;

function drop(key: string) {
	bytes -= pages.get(key)?.body.byteLength ?? 0;
	pages.delete(key);
}

/** Forgets every page, and any being rendered now from what the database said before. */
export function pagesChanged() {
	generation++;
	pages.clear();
	bytes = 0;
}

/** Changes whenever pages may have. Read it before rendering, and give it to `keepPage`. */
export function pageGeneration() {
	return generation;
}

export function keptPage(key: string, now = Date.now()): Response | null {
	const page = pages.get(key);
	if (!page) return null;
	if (page.until <= now) {
		drop(key);
		return null;
	}
	pages.delete(key);
	pages.set(key, page);
	return new Response(page.body, { headers: page.headers });
}

/** Keeps a finished response until `until`, and returns one to send in its place. */
export async function keepPage(
	key: string,
	response: Response,
	until: number,
	since: number
): Promise<Response> {
	if (response.status !== 200 || response.headers.has('set-cookie')) return response;
	const body = new Uint8Array(await response.arrayBuffer());
	const headers = [...response.headers];
	// Something changed while it was being rendered, so it may already be out of date.
	if (since === generation && body.byteLength <= MAX_PAGE_BYTES) {
		drop(key);
		pages.set(key, { body, headers, until });
		bytes += body.byteLength;
		for (const oldest of pages.keys()) {
			if (bytes <= MAX_BYTES) break;
			drop(oldest);
		}
	}
	return new Response(body, { headers });
}

/** Tables that public pages show nothing from. */
const PRIVATE_TABLES =
	/^(?:INSERT INTO|UPDATE|DELETE FROM)\s+(?:album_daily_stats|traffic_daily|ephemeral|error_reports|enquiries|leads|api_tokens|passkeys|push_subscriptions|bookings|booking_albums|billing_addresses|invoices|invoice_bookings)\b/i;
/** Counting views, opens and downloads, which happens on nearly every visit. */
const COUNTERS =
	/^UPDATE\s+(?:albums|photos)\s+SET\s+(?:(views|opens|downloads|photo_downloads|album_downloads)\s*=\s*\1\s*\+|first_download_at\s*=)/i;

/** Whether a statement could change a public page. Anything not recognised is taken to. */
export function changesPages(sql: string) {
	const text = sql.trimStart();
	return !/^SELECT\b/i.test(text) && !PRIVATE_TABLES.test(text) && !COUNTERS.test(text);
}
