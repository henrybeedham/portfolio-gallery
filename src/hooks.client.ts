/**
 * Errors in visitors' browsers are posted to /site/errors and kept with the server's under
 * Settings → Errors. A few per page at most, so a loop of errors can't flood it.
 */
import type { ClientInit, HandleClientError } from '@sveltejs/kit/hooks';

let sent = 0;
const MAX_PER_PAGE = 5;

function report(error: unknown, extra: { message?: string } = {}) {
	if (sent >= MAX_PER_PAGE) return;
	sent++;
	const value = error instanceof Error ? error : null;
	const body = JSON.stringify({
		name: value?.name ?? 'Error',
		message: value?.message ?? extra.message ?? String(error),
		stack: value?.stack ?? '',
		path: location.pathname
	});
	try {
		// Lasts beyond the page, if the error leads straight to a navigation.
		if (!navigator.sendBeacon?.('/site/errors', new Blob([body], { type: 'application/json' }))) {
			void fetch('/site/errors', {
				method: 'POST',
				body,
				headers: { 'content-type': 'application/json' },
				keepalive: true
			}).catch(() => {});
		}
	} catch {
		// Nothing more to be done.
	}
}

export const init: ClientInit = () => {
	addEventListener('error', (event) => report(event.error, { message: event.message }));
	addEventListener('unhandledrejection', (event) => report(event.reason));
};

/** Only errors in the site's own code: not 404s and others SvelteKit or the app expected. */
export const handleError: HandleClientError = ({ kind, error }) => {
	if (kind !== 'unknown') return;
	report(error);
	return { message: 'Something went wrong.' };
};
