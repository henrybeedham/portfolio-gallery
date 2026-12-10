/**
 * Counting views from the browser. Pages post once they're actually shown (never from a `load`),
 * so preloading a link on hover doesn't count.
 */

/** Posts a small JSON body that survives the page being closed. Failures don't matter. */
export function sendBeacon(url: string, body: Record<string, unknown>) {
	fetch(url, {
		method: 'POST',
		keepalive: true,
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body)
	}).catch(() => {});
}

/**
 * Where the visit came from: the previous page after a navigation within the site, otherwise the
 * document's referrer; plus a `utm_source` or `ref` tag from the address, for links you share.
 */
export function visitDetails(from?: URL | null) {
	const params = new URL(location.href).searchParams;
	return {
		referrer: from ? from.href : document.referrer,
		tag: params.get('utm_source') ?? params.get('ref') ?? undefined
	};
}
