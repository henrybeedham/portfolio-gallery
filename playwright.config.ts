import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests in real browsers, against the production build (`bun run build` first).
 *
 * - admin: the admin area in desktop Chromium, signed in once by auth.setup.ts.
 * - public / public-mobile: the visitor's side in desktop Chromium and in an iPhone-sized WebKit
 *   (Safari's engine), since clients mostly open their galleries on phones.
 */
const port = Number(process.env.E2E_PORT) || 4173;
const baseURL = `http://127.0.0.1:${port}`;
const CI = !!process.env.CI;

export default defineConfig({
	testDir: 'tests/e2e',
	outputDir: 'test-results',
	// One server and one database, so tests run in turn.
	workers: 1,
	fullyParallel: false,
	forbidOnly: CI,
	retries: CI ? 1 : 0,
	timeout: 60_000,
	expect: { timeout: 10_000 },
	reporter: CI ? [['github'], ['html', { open: 'never' }], ['list']] : [['list']],
	use: {
		baseURL,
		trace: 'retain-on-failure',
		screenshot: 'only-on-failure',
		video: 'retain-on-failure',
		locale: 'en-GB',
		timezoneId: 'Europe/London'
	},
	webServer: {
		command: 'node tests/e2e/serve.mjs',
		url: `${baseURL}/healthz`,
		env: { E2E_PORT: String(port) },
		reuseExistingServer: false,
		timeout: 60_000,
		stdout: 'pipe',
		stderr: 'pipe'
	},
	projects: [
		{ name: 'setup', testMatch: /auth\.setup\.ts/ },
		{
			name: 'admin',
			testMatch: /admin\.spec\.ts/,
			dependencies: ['setup'],
			use: { ...devices['Desktop Chrome'], storageState: 'test-results/.auth/admin.json' }
		},
		{
			name: 'public',
			testMatch: /public\.spec\.ts/,
			dependencies: ['setup'],
			use: { ...devices['Desktop Chrome'] }
		},
		{
			name: 'public-mobile',
			testMatch: /public\.spec\.ts/,
			dependencies: ['setup'],
			use: { ...devices['iPhone 15'] }
		}
	]
});
