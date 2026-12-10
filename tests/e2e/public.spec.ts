/**
 * What clients and visitors see, run in desktop Chromium and in an iPhone-sized WebKit. Data is set
 * up through the admin's API; the browser is a signed-out visitor.
 */
import { expect, test } from '@playwright/test';
import {
	adminApi,
	createAlbum,
	expectNoHorizontalScroll,
	unique,
	uploadPhotos,
	watchForErrors
} from './helpers.js';

test('the homepage lists galleries and fits the screen', async ({ page, baseURL }, testInfo) => {
	const api = await adminApi(baseURL!);
	const title = unique(testInfo, 'Homepage Listing');
	const album = await createAlbum(api, { title, show_on_home: 'on' });
	await uploadPhotos(api, album.id, [{ name: 'cover.jpg', color: '#557799' }]);

	const errors = watchForErrors(page);
	await page.goto('/');
	await expect(page.getByText(title)).toBeVisible();
	await expectNoHorizontalScroll(page);
	await page.getByText(title).click();
	await expect(page).toHaveURL(new RegExp(`/${album.slug}$`));
	errors.check();
});

test('an album opens in the viewer, steps through photos and closes', async ({
	page,
	baseURL,
	isMobile
}, testInfo) => {
	const api = await adminApi(baseURL!);
	const title = unique(testInfo, 'Viewer Test');
	const album = await createAlbum(api, { title });
	const photos = await uploadPhotos(api, album.id, [
		{ name: 'first.jpg', caption: 'First photo', takenAt: '2026:01:01 10:00:00' },
		{
			name: 'second.jpg',
			caption: 'Second photo',
			color: '#aa5533',
			takenAt: '2026:01:01 11:00:00'
		},
		{ name: 'third.jpg', caption: 'Third photo', color: '#33aa55', takenAt: '2026:01:01 12:00:00' }
	]);

	const errors = watchForErrors(page);
	await page.goto(`/${album.slug}`);
	await expect(page.getByRole('heading', { name: title })).toBeVisible();
	await expectNoHorizontalScroll(page);

	const tiles = page.locator('a[href*="/photo/"]');
	await expect(tiles).toHaveCount(3);
	// Thumbnails really load.
	await expect
		.poll(() =>
			tiles
				.first()
				.locator('img')
				.evaluate((img: HTMLImageElement) => img.naturalWidth)
		)
		.toBeGreaterThan(0);

	await page.getByRole('link', { name: 'First photo' }).click();
	const viewer = page.getByRole('dialog', { name: 'Photo viewer' });
	await expect(viewer).toBeVisible();
	await expect(page).toHaveURL(new RegExp(`/${album.slug}/photo/${photos[0].id}`));
	await expect(viewer.getByRole('img', { name: 'First photo' })).toBeVisible();

	// Phones swipe (the arrow buttons are hidden on narrow screens); computers have buttons and keys.
	if (isMobile) {
		await expect(viewer.getByRole('button', { name: 'Next photo' })).toBeHidden();
		await page.keyboard.press('ArrowRight');
	} else {
		await viewer.getByRole('button', { name: 'Next photo' }).click();
	}
	await expect(page).toHaveURL(new RegExp(`/photo/${photos[1].id}`));
	await expect(viewer.getByRole('img', { name: 'Second photo' })).toBeVisible();

	await page.keyboard.press('ArrowRight');
	await expect(page).toHaveURL(new RegExp(`/photo/${photos[2].id}`));
	await page.keyboard.press('ArrowLeft');
	await expect(page).toHaveURL(new RegExp(`/photo/${photos[1].id}`));

	await viewer.getByRole('button', { name: 'Close viewer' }).click();
	await expect(viewer).toBeHidden();
	await expect(page).toHaveURL(new RegExp(`/${album.slug}$`));

	// A photo's own address works when opened directly, as a shared link would be.
	await page.goto(`/${album.slug}/photo/${photos[2].id}`);
	await expect(page.getByRole('img', { name: 'Third photo' })).toBeVisible();
	errors.check();
});

test('downloading the album starts a ZIP download', async ({
	page,
	baseURL,
	browserName
}, testInfo) => {
	test.skip(browserName === 'webkit', 'Mobile Safari hands downloads to the system');
	const api = await adminApi(baseURL!);
	const album = await createAlbum(api, { title: unique(testInfo, 'Download Test') });
	await uploadPhotos(api, album.id, [{ name: 'a.jpg' }, { name: 'b.jpg' }]);

	await page.goto(`/${album.slug}`);
	const download = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Download all photos' }).click();
	expect((await download).suggestedFilename()).toMatch(/\.zip$/);
});

test('a password-protected album asks for its password', async ({ page, baseURL }, testInfo) => {
	const api = await adminApi(baseURL!);
	const title = unique(testInfo, 'Password Test');
	const album = await createAlbum(api, {
		title,
		password_enabled: 'on',
		password: 'correct-horse'
	});
	await uploadPhotos(api, album.id, [{ name: 'secret.jpg', caption: 'Secret photo' }]);

	const errors = watchForErrors(page);
	await page.goto(`/${album.slug}`);
	const password = page.getByPlaceholder('Password');
	await expect(password).toBeVisible();
	await expect(page.getByRole('link', { name: 'Secret photo' })).toHaveCount(0);
	await expectNoHorizontalScroll(page);

	await password.fill('wrong-horse');
	await page.getByRole('button', { name: 'View Gallery' }).click();
	await expect(page.getByRole('alert')).toContainText('incorrect');

	await password.fill('correct-horse');
	await page.getByRole('button', { name: 'View Gallery' }).click();
	await expect(page.getByRole('link', { name: 'Secret photo' })).toBeVisible();

	// It stays open on reload.
	await page.reload();
	await expect(page.getByRole('link', { name: 'Secret photo' })).toBeVisible();
	errors.check();
});

test('an expired album says so', async ({ page, baseURL }, testInfo) => {
	const api = await adminApi(baseURL!);
	const album = await createAlbum(api, {
		title: unique(testInfo, 'Expired Test'),
		expires_at: '2020-01-01T00:00'
	});
	await uploadPhotos(api, album.id, [{ name: 'old.jpg', caption: 'Old photo' }]);
	await page.goto(`/${album.slug}`);
	await expect(page.getByText(/expired/i).first()).toBeVisible();
	await expect(page.getByRole('link', { name: 'Old photo' })).toHaveCount(0);
});

test('a missing gallery shows a friendly 404', async ({ page }) => {
	const response = await page.goto('/no-such-gallery-here');
	expect(response?.status()).toBe(404);
	await expect(page.getByRole('heading', { name: /could not be found/ })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Return home' })).toBeVisible();
	await expectNoHorizontalScroll(page);
});
