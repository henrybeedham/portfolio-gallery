import { defineConfig } from 'vitest/config';

/**
 * Two projects:
 *  - unit: server modules and shared code, run through the SvelteKit plugin (vite.config.ts) so
 *    `$app/env` resolves. Each test file gets its own empty DATA_DIR (tests/unit/setup.ts).
 *  - integration: HTTP tests against the production build (`node server.js`), started once by
 *    tests/integration/global-setup.ts. Run `bun run build` first.
 */
export default defineConfig({
	test: {
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'unit',
					include: ['tests/unit/**/*.test.ts'],
					setupFiles: ['tests/unit/setup.ts'],
					environment: 'node',
					testTimeout: 20_000
				}
			},
			{
				test: {
					name: 'integration',
					include: ['tests/integration/**/*.test.ts'],
					globalSetup: ['tests/integration/global-setup.ts'],
					environment: 'node',
					// One server for every file, and rate limits are per address, so files run in turn.
					fileParallelism: false,
					testTimeout: 30_000,
					hookTimeout: 60_000
				}
			}
		]
	}
});
