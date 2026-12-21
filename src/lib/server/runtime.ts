/**
 * Where the app is running. A long-running server (Docker, `bun run start`, `bun run dev`) keeps
 * state in memory and does work in the background. Serverless hosting (Vercel) runs many short-lived
 * instances that stop once they've answered, so shared state goes in the database and work has to
 * finish within a request, or within `background()`'s grace period after it.
 */
export const serverless = Boolean(process.env.VERCEL || process.env.GALLERY_SERVERLESS);

type RequestContext = { waitUntil?: (promise: Promise<unknown>) => void };

/**
 * Vercel's context for the request being handled, which is where `waitUntil` from
 * @vercel/functions comes from too. Read directly, because that package's index loads a few
 * hundred modules, which every cold start would pay for.
 */
function requestContext(): RequestContext | undefined {
	const store = (globalThis as Record<symbol, { get?: () => RequestContext } | undefined>)[
		Symbol.for('@vercel/request-context')
	];
	return store?.get?.();
}

let after: () => void = () => {};

/** Sets what runs once each piece of background work is done (cdn.ts, which imports this module). */
export function afterBackground(run: () => void) {
	after = run;
}

/**
 * Work that needn't hold up the response. A server just carries on with it; a serverless instance
 * is kept alive until it's done (within the function's time limit).
 */
export function background(work: Promise<unknown> | (() => Promise<unknown>)) {
	const promise = (typeof work === 'function' ? work() : work)
		.catch(async (error) => {
			console.warn('[gallery] Background work failed:', error);
			// Loaded here, since errors.ts needs the database, which needs this module.
			const { recordError } = await import('./errors.js');
			await recordError({ source: 'server', error, path: '(background)' });
		})
		.finally(() => after());
	requestContext()?.waitUntil?.(promise);
}
