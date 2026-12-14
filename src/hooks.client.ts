/**
 * Errors in visitors' browsers are posted to /site/errors and kept with the server's under
 * Settings → Errors. A few per page at most, so a loop of errors can't flood it.
 *
 * Requests that got no answer aren't reported: they come from lost connections, pages being left,
 * and pages from before a deploy asking for code that has gone (crawlers keep those for days). A
 * page that can't start for want of its code reloads once instead, which gets the new version.
 */
import type { ClientInit, HandleClientError } from '@sveltejs/kit/hooks';
import { version } from '$app/env';
import { isCodeLoadFailure, isLoadFailure, pageStart } from '#lib/load-failures.js';

let sent = 0;
const MAX_PER_PAGE = 5;

function report(error: unknown, extra: { message?: string } = {}) {
	const value = error instanceof Error ? error : null;
	const message = value?.message ?? extra.message ?? String(error);
	if (sent >= MAX_PER_PAGE || isLoadFailure(message)) return;
	sent++;
	const body = JSON.stringify({
		name: value?.name ?? 'Error',
		message,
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

/** The version the server is running, or null if it can't be reached. */
async function serverVersion(): Promise<string | null> {
	try {
		const response = await fetch('/_app/version.json', { cache: 'no-store' });
		return response.ok ? (await response.json()).version : null;
	} catch {
		return null;
	}
}

/** Whether this address may be reloaded: once in five minutes, so it can't go round in circles. */
function mayReload() {
	const key = `reloaded:${location.pathname}`;
	try {
		if (Date.now() - Number(sessionStorage.getItem(key)) < 5 * 60 * 1000) return false;
		sessionStorage.setItem(key, String(Date.now()));
		return true;
	} catch {
		return false; // No storage, so no telling.
	}
}

/** The page's own code didn't load, so it can be read but not used. */
const cannotStart = (error: unknown): error is Error =>
	!pageStart.done && error instanceof Error && isCodeLoadFailure(error.message);

let recovering = false;

/** Reloads a page that can't start, or reports it if that has been tried. */
async function recover(error: Error) {
	if (recovering) return;
	recovering = true;
	const current = await serverVersion();
	// Offline, a reload would lose the page that's there.
	if (!current) return;
	if (mayReload()) location.reload();
	// The files should be there, and a second try didn't get them either.
	else if (current === version) {
		report(new Error(`The page couldn’t start: ${error.message}`));
	}
}

export const init: ClientInit = () => {
	addEventListener('error', (event) => report(event.error, { message: event.message }));
	addEventListener('unhandledrejection', ({ reason }) => {
		// The root layout's code, which SvelteKit loads before anything that handleError covers.
		if (cannotStart(reason)) void recover(reason);
		else report(reason);
	});
};

/** Only errors in the site's own code: not 404s and others SvelteKit or the app expected. */
export const handleError: HandleClientError = ({ kind, error }) => {
	if (kind !== 'unknown') return;
	if (cannotStart(error)) {
		void recover(error);
		// Never answering keeps the page as the server sent it, where SvelteKit would replace it with
		// an error page. Once a page has started, SvelteKit follows the link in full instead.
		return new Promise<never>(() => {});
	}
	report(error);
	return { message: 'Something went wrong.' };
};
