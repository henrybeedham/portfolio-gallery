import crypto from 'node:crypto';
import {
	expect,
	request,
	type APIRequestContext,
	type Browser,
	type Page,
	type TestInfo
} from '@playwright/test';
import { makePhoto, type PhotoOptions } from '../fixtures/images.js';

export const ADMIN = { username: 'admin', password: 'e2e-test-password' };
export const STORAGE_STATE = 'test-results/.auth/admin.json';

/** An API client signed in as the admin, for setting up data quickly. */
export async function adminApi(baseURL: string): Promise<APIRequestContext> {
	return request.newContext({
		baseURL,
		storageState: STORAGE_STATE,
		extraHTTPHeaders: { origin: baseURL }
	});
}

/** Creates an album through the admin's form. */
export async function createAlbum(
	api: APIRequestContext,
	fields: Record<string, string>
): Promise<{ id: number; slug: string }> {
	const response = await api.post('/admin/albums/new', {
		form: { is_public: 'on', ...fields },
		headers: { accept: 'text/html' },
		maxRedirects: 0
	});
	expect(response.status(), await response.text()).toBe(303);
	const id = Number(/\/admin\/albums\/(\d+)$/.exec(response.headers().location ?? '')?.[1]);
	const slug =
		fields.slug ??
		fields.title
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-|-$/g, '');
	return { id, slug };
}

/** Uploads generated photos to an album with the chunked upload protocol. */
export async function uploadPhotos(
	api: APIRequestContext,
	albumId: number,
	photos: (PhotoOptions & { name: string })[]
) {
	const uploaded: { id: number; key: string; name: string }[] = [];
	for (const { name, ...options } of photos) {
		const data = await makePhoto(options);
		const response = await api.post(`/admin/api/albums/${albumId}/upload`, {
			data,
			headers: {
				'content-type': 'application/octet-stream',
				'x-upload-id': crypto.randomBytes(16).toString('hex'),
				'x-upload-offset': '0',
				'x-upload-size': String(data.length),
				'x-filename': encodeURIComponent(name)
			}
		});
		expect(response.status(), await response.text()).toBe(200);
		uploaded.push((await response.json()).photo);
	}
	return uploaded;
}

/** A name unique to this test run and project, so the desktop and phone runs don't collide. */
export function unique(testInfo: TestInfo, base: string) {
	return `${base} ${testInfo.project.name} ${crypto.randomBytes(2).toString('hex')}`;
}

/** Fails the test on uncaught page errors and console errors, the signs of a broken page. */
export function watchForErrors(page: Page) {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
	page.on('console', (message) => {
		if (message.type() !== 'error') return;
		const text = message.text();
		// Expected 4xx from deliberately wrong passwords and similar aren't page faults.
		if (/Failed to load resource: the server responded with a status of 4\d\d/.test(text)) return;
		errors.push(`console: ${text}`);
	});
	return {
		check: () => expect(errors, errors.join('\n')).toEqual([])
	};
}

/** The page fits the screen: nothing makes it scroll sideways. */
export async function expectNoHorizontalScroll(page: Page, label = page.url()) {
	// Measured once the web fonts are in, since a fallback font can be wider or narrower.
	const overflow = await page.evaluate(async () => {
		await document.fonts.ready;
		return document.documentElement.scrollWidth - document.documentElement.clientWidth;
	});
	expect(overflow, `${label} scrolls sideways`).toBeLessThanOrEqual(1);
}

/** A signed-out browser context, whatever the project's saved session. */
export function visitorContext(browser: Browser) {
	return browser.newContext({ storageState: { cookies: [], origins: [] } });
}
