import { expect, test as setup } from '@playwright/test';
import { ADMIN, STORAGE_STATE } from './helpers.js';

setup('sign in through the login page', async ({ page }) => {
	await page.goto('/admin');
	await expect(page).toHaveURL(/\/admin\/login/);
	await page.getByLabel('Username').fill(ADMIN.username);
	await page.getByLabel('Password').fill(ADMIN.password);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page).toHaveURL(/\/admin$/);
	await page.context().storageState({ path: STORAGE_STATE });
});
