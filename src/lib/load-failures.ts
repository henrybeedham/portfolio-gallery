/**
 * Telling requests that failed on the way (a lost connection, a file that a deploy replaced) from
 * faults in the app's own code. Browsers report both as a TypeError, each in its own words: Chrome,
 * then Safari, then Firefox.
 */

/** One of the app's code files didn't load. */
export const isCodeLoadFailure = (message: string) =>
	/^(?:Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module)/i.test(
		message
	);

/** Any request that got no answer, including for a code file. */
export const isLoadFailure = (message: string) =>
	isCodeLoadFailure(message) ||
	/^(?:Failed to fetch|Load failed|NetworkError when attempting to fetch resource)/.test(message);

/** Whether this page has started: set by the root layout, read by hooks.client.ts. */
export const pageStart = { done: false };
