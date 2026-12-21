import nodeAdapter from '@sveltejs/adapter-node';
import vercelAdapter from '@sveltejs/adapter-vercel';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import { functionRegions } from './src/lib/server/vercel-region.ts';

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// Vercel's build sets VERCEL; everywhere else the app is a Node server (server.js).
			adapter: process.env.VERCEL
				? vercelAdapter({
						runtime: 'nodejs24.x',
						// Beside the database, rather than Vercel's default of Washington, D.C.
						regions: functionRegions(process.env),
						// Album ZIPs stream for as long as this allows (they resume if cut off), and
						// a maintenance job's poll works for 20 seconds (jobs.ts).
						maxDuration: 300,
						memory: 2048
					})
				: nodeAdapter(),
			// OpenTelemetry spans for requests, loads and actions; they're only sent anywhere when
			// OTEL_EXPORTER_OTLP_ENDPOINT is set (src/instrumentation.server.ts).
			tracing: { server: true },
			// Only the admin area registers it (push-client.ts), so public pages are left alone.
			serviceWorker: { register: false },
			// Every stylesheet goes inside the page (the global one, which holds every Tailwind class in
			// the app, is about 146 KB, 26 KB gzipped), so the first paint doesn't wait for a separate
			// request queued behind the page's scripts. On a throttled phone this took the first paint
			// of an album from 3.7 s to 1.2 s. Keep this above the global stylesheet's size.
			inlineStyleThreshold: 200_000,
			// SvelteKit's own cross-site form check is off because it also refuses form posts that
			// carry no Origin header, which is how MCP apps call the OAuth token endpoint. The same
			// check, with that one exception, is in hooks.server.ts.
			csrf: { trustedOrigins: ['*'] },
			csp: {
				// Hashes rather than a nonce, so a page kept by a CDN (cdn.ts) doesn't reuse one.
				mode: 'hash',
				directives: {
					'default-src': ['self'],
					// SvelteKit adds a nonce for its own inline bootstrap script.
					'script-src': ['self'],
					// Components set inline style attributes (accent colours, layout sizes).
					'style-src': ['self', 'unsafe-inline'],
					// Album descriptions may embed images from other sites.
					'img-src': ['self', 'data:', 'blob:', 'https:'],
					'font-src': ['self', 'data:'],
					'connect-src': ['self'],
					'object-src': ['none'],
					'base-uri': ['self'],
					'form-action': ['self'],
					'frame-ancestors': ['self']
				}
			}
		})
	]
});
