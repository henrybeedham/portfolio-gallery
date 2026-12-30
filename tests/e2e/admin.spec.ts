/** The admin area in desktop Chromium, signed in (auth.setup.ts). */
import { expect, test } from '@playwright/test';
import { makePhoto } from '../fixtures/images.js';
import {
	adminApi,
	expectNoHorizontalScroll,
	unique,
	visitorContext,
	watchForErrors
} from './helpers.js';

const PAGES = [
	'/admin',
	'/admin/albums',
	'/admin/albums/new',
	'/admin/jobs',
	'/admin/jobs/new',
	'/admin/jobs/calendar',
	'/admin/invoices',
	'/admin/invoices/new',
	'/admin/invoices/settings',
	'/admin/invoices/tax-year',
	'/admin/enquiries',
	'/admin/analytics',
	'/admin/settings/appearance',
	'/admin/settings',
	'/admin/settings/backups',
	'/admin/settings/storage',
	'/admin/settings/features',
	'/admin/settings/errors',
	'/admin/lightroom',
	'/admin/widgets',
	'/admin/mcp'
];

test('every admin page loads without errors', async ({ page }) => {
	const errors = watchForErrors(page);
	for (const path of PAGES) {
		const response = await page.goto(path);
		expect(response?.status(), path).toBe(200);
		await expect(page.locator('main').first(), path).toBeVisible();
	}
	errors.check();
});

test('admin pages fit a 360px phone', async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 740 });
	for (const path of PAGES) {
		await page.goto(path);
		await expectNoHorizontalScroll(page, path);
	}
});

test('create an album, upload photos and see them as a visitor', async ({
	page,
	browser
}, testInfo) => {
	const errors = watchForErrors(page);
	const title = unique(testInfo, 'Admin Upload');
	await page.goto('/admin/albums/new');
	await page.getByLabel('Title').fill(title);
	await page.getByRole('button', { name: 'Create Album' }).click();
	await expect(page).toHaveURL(/\/admin\/albums\/\d+$/);

	await page.locator('input[type="file"]').setInputFiles([
		{ name: 'beach.jpg', mimeType: 'image/jpeg', buffer: await makePhoto({ color: '#3399cc' }) },
		{ name: 'forest.jpg', mimeType: 'image/jpeg', buffer: await makePhoto({ color: '#33aa55' }) }
	]);
	await expect(page.getByRole('button', { name: 'Select beach.jpg' })).toBeVisible({
		timeout: 30_000
	});
	await expect(page.getByRole('button', { name: 'Select forest.jpg' })).toBeVisible();

	const slug = await page.getByLabel('URL slug').inputValue();
	const visitor = await visitorContext(browser);
	const visitorPage = await visitor.newPage();
	await visitorPage.goto(`/${slug}`);
	await expect(visitorPage.locator('a[href*="/photo/"]')).toHaveCount(2);
	await visitor.close();
	errors.check();
});

test('a long list arrives with its first rows and fills in the rest', async ({
	page,
	baseURL
}, testInfo) => {
	const title = unique(testInfo, 'Long List');
	const api = await adminApi(baseURL!);
	for (let i = 0; i < 45; i++) {
		const response = await api.post('/admin/jobs/new', {
			form: { title: `${title} ${i}`, status: 'confirmed' },
			headers: { accept: 'text/html' },
			maxRedirects: 0
		});
		expect(response.status()).toBe(303);
	}
	const path = `/admin/jobs?q=${encodeURIComponent(title)}`;
	const html = await (await api.get(path, { headers: { accept: 'text/html' } })).text();
	expect(html.match(/data-slot="table-row"/g)).toHaveLength(41); // and the heading row
	await api.dispose();

	const rows = page.locator('tbody tr');
	await page.goto(path);
	await expect(rows).toHaveCount(45);
	// Coming back from a job draws them all at once.
	await rows.last().getByRole('link', { name: title }).first().click();
	await expect(page).toHaveURL(/\/admin\/jobs\/\d+$/);
	await page.goBack();
	await expect(rows).toHaveCount(45);
});

test('a job, its invoice and the PDF', async ({ page }, testInfo) => {
	const errors = watchForErrors(page);
	const title = unique(testInfo, 'Charity Ball');
	await page.goto('/admin/jobs/new');
	await page.getByLabel('Name').fill(title);
	await page.getByLabel(/^Date/).fill('2026-11-20');
	await page.getByLabel(/^Start time/).fill('18:00');
	await page.getByLabel(/^End time/).fill('23:00');
	await page.getByRole('button', { name: /Save Job|Create Job|Add Job/ }).click();
	await expect(page).toHaveURL(/\/admin\/jobs\/\d+$/);
	await expect(page.getByRole('heading', { name: title })).toBeVisible();

	await page.getByRole('link', { name: 'New invoice' }).click();
	await expect(page).toHaveURL(/\/admin\/invoices\/new\?job=\d+/);
	// The job's five hours are filled in.
	await expect(page.getByLabel('Item 1 quantity')).toHaveValue('5');
	await page.getByLabel('Item 1 rate').fill('60');

	// The live preview renders: a PDF from the server, in an iframe (the CSP rules out blob URLs).
	const preview = page.locator('iframe[title="Invoice preview"]').first();
	await expect(preview).toHaveAttribute('src', /^\/admin\/api\/invoices\/preview\/[\w-]+/, {
		timeout: 20_000
	});
	const src = await preview.getAttribute('src');
	const pdfPreview = await page.request.get(src!);
	expect(pdfPreview.headers()['content-type']).toBe('application/pdf');

	await page.getByRole('button', { name: 'Create Invoice' }).click();
	await expect(page).toHaveURL(/\/admin\/invoices\/\d+$/);
	const id = /\/admin\/invoices\/(\d+)$/.exec(page.url())![1];

	const pdf = await page.request.get(`/admin/api/invoices/${id}/pdf`);
	expect(pdf.status()).toBe(200);
	expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');
	errors.check();
});

test('an enquiry from the homepage becomes a job', async ({ page, browser }, testInfo) => {
	// Turn enquiries on.
	await page.goto('/admin/settings/features');
	const toggle = page.getByRole('switch', { name: 'Enquiries' });
	if ((await toggle.getAttribute('aria-checked')) !== 'true') await toggle.click();
	await page.getByRole('button', { name: 'Save Features' }).click();
	await expect(page.getByText('Features saved')).toBeVisible();

	// A visitor sends one.
	const name = unique(testInfo, 'Grace Hopper');
	const visitor = await visitorContext(browser);
	const home = await visitor.newPage();
	await home.goto('/');
	await home.getByLabel(/^Name/).fill(name);
	await home.getByLabel(/^Email/).fill('grace@example.com');
	await home.getByLabel('Message').fill('We are planning a summer ball and would love photos.');
	await home.getByRole('button', { name: 'Send Enquiry' }).click();
	await expect(home.getByRole('status')).toContainText('your enquiry has been sent');
	await visitor.close();

	// It arrives, and becomes a tentative job.
	await page.goto('/admin/enquiries');
	const card = page.locator('article, li, section').filter({ hasText: name }).first();
	await expect(card).toBeVisible();
	await card.getByRole('button', { name: 'Make Job' }).click();
	await expect(page).toHaveURL(/\/admin\/jobs\/\d+$/);
	await expect(page.getByText(name).first()).toBeVisible();
});

test('sidebar sections fold away and remember it', async ({ page }) => {
	await page.context().clearCookies({ name: 'admin-nav' });
	await page.goto('/admin');
	const nav = page.getByRole('navigation', { name: 'Admin' }).first();
	const work = nav.getByRole('button', { name: 'Work' });
	const apps = nav.getByRole('button', { name: 'Apps' });
	// Work starts open, the rest closed.
	await expect(work).toHaveAttribute('aria-expanded', 'true');
	await expect(apps).toHaveAttribute('aria-expanded', 'false');
	await expect(nav.getByRole('link', { name: 'Galleries' })).toBeVisible();
	await expect(nav.getByRole('link', { name: 'Lightroom' })).toBeHidden();

	await apps.click();
	await expect(nav.getByRole('link', { name: 'Lightroom' })).toBeVisible();
	await page.reload();
	await expect(nav.getByRole('button', { name: 'Apps' })).toHaveAttribute('aria-expanded', 'true');

	// Arriving on a page under Settings opens that section.
	await page.goto('/admin/settings/backups');
	await expect(nav.getByRole('button', { name: 'Settings' })).toHaveAttribute(
		'aria-expanded',
		'true'
	);
	await expect(nav.getByRole('link', { name: 'Backups' })).toHaveAttribute('aria-current', 'page');
});

test('turning a feature off takes it out of the admin', async ({ page }) => {
	await page.goto('/admin/settings/features');
	const invoices = page.getByRole('switch', { name: 'Invoices' });
	await expect(invoices).toHaveAttribute('aria-checked', 'true');
	await invoices.click();
	await page.getByRole('button', { name: 'Save Features' }).click();
	await expect(page.getByText('Features saved')).toBeVisible();
	try {
		const nav = page.getByRole('navigation', { name: 'Admin' }).first();
		await expect(nav.getByRole('link', { name: 'Invoices' })).toHaveCount(0);
		await page.goto('/admin');
		await expect(page.getByRole('link', { name: 'New Invoice' })).toHaveCount(0);
		await expect(page.getByRole('region', { name: 'Money' })).toHaveCount(0);
		expect((await page.goto('/admin/invoices'))?.status()).toBe(404);
	} finally {
		await page.goto('/admin/settings/features');
		await page.getByRole('switch', { name: 'Invoices' }).click();
		await page.getByRole('button', { name: 'Save Features' }).click();
		await expect(page.getByText('Features saved')).toBeVisible();
	}
});

test('changing the site title shows on the homepage', async ({ page }, testInfo) => {
	const title = unique(testInfo, 'Studio');
	await page.goto('/admin/settings');
	await page.getByLabel('Site title').fill(title);
	await page.getByRole('button', { name: 'Save Settings' }).click();
	await expect(page.getByText('Settings saved')).toBeVisible();
	await page.goto('/');
	await expect(page).toHaveTitle(new RegExp(title));
});

test('signing out returns to the login page', async ({ browser }) => {
	// A separate sign-in, so the saved session other tests use stays valid.
	const context = await visitorContext(browser);
	const page = await context.newPage();
	await page.goto('/admin/login');
	await page.getByLabel('Username').fill('admin');
	await page.getByLabel('Password').fill('e2e-test-password');
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page).toHaveURL(/\/admin$/);
	await page.getByRole('button', { name: 'Logout' }).first().click();
	await expect(page).toHaveURL(/\/admin\/login/);
	await context.close();
});

test('a lead is written to, followed up and becomes a job', async ({ page }, testInfo) => {
	const errors = watchForErrors(page);
	await page.goto('/admin/settings/features');
	const toggle = page.getByRole('switch', { name: 'Leads' });
	if ((await toggle.getAttribute('aria-checked')) !== 'true') await toggle.click();
	await page.getByRole('button', { name: 'Save Features' }).click();
	await expect(page.getByText('Features saved')).toBeVisible();

	const name = unique(testInfo, 'Copper Kettle');
	await page.goto('/admin/leads/profile');
	await page.getByLabel('Areas').fill('York');
	await page.getByRole('button', { name: 'Save Profile' }).click();
	await expect(page.getByText('Profile saved')).toBeVisible();

	await page.goto('/admin/leads/new');
	await page.getByLabel('Name', { exact: true }).fill(name);
	await page.getByLabel('Email', { exact: true }).fill('hello@example.com');
	await page.getByLabel('Subject').fill('Your new menu');
	await page.getByLabel('Message').fill('Hello,\nWould you like photographs?');
	await page.getByLabel('Fit', { exact: true }).selectOption('Strong fit');
	await page.getByRole('button', { name: 'Create Lead' }).click();
	await expect(page).toHaveURL(/\/admin\/leads\/\d+$/);
	// Saving again keeps the fit.
	await page.reload();
	await expect(page.getByLabel('Fit', { exact: true })).toHaveValue('5');
	await expect(page.getByRole('link', { name: 'Open in Email' })).toHaveAttribute(
		'href',
		/^mailto:hello@example\.com\?subject=Your%20new%20menu&body=Hello%2C%0D%0AWould/
	);

	await page.getByRole('radio', { name: 'Contacted' }).click();
	await expect(page.getByLabel('Follow up on')).not.toHaveValue('');
	await page.setViewportSize({ width: 360, height: 780 });
	await expectNoHorizontalScroll(page);
	await page.goto('/admin/leads?show=contacted');
	await expect(page.getByRole('link', { name })).toBeVisible();
	await expectNoHorizontalScroll(page);

	await page.getByRole('link', { name }).click();
	await page.getByRole('radio', { name: 'Replied' }).click();
	await page.getByRole('button', { name: 'Make Job' }).click();
	await expect(page).toHaveURL(/\/admin\/jobs\/\d+$/);
	await expect(page.getByRole('heading', { name })).toBeVisible();
	errors.check();
});
