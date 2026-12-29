// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		interface Error {
			message: string;
			/** A short reference for an unexpected error, also on its row under Settings → Errors. */
			reference?: string;
		}
		interface Locals {
			isAdmin: boolean;
			/** The iPhone app's token this request came with (app-auth.ts); it's signed in as the admin. */
			appToken?: number;
			/** When the page stops being one every visitor can be sent (cdn.ts, page-cache.ts). */
			keepUntil?: number;
		}
		interface PageData {
			/**
			 * The site's appearance from the root layout, replaced by the admin's in the admin area and
			 * by an album's own theme on its pages.
			 */
			theme: import('#lib/types.js').PageTheme;
		}
		interface PageState {
			/** Id of the photo shown in the album lightbox (shallow routing). */
			lightbox?: number;
		}
		// interface Platform {}
	}
}

export {};
