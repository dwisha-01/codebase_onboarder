import { expect, test as setup } from '@playwright/test';
import { AUTH_FILE } from '../playwright.config';

// The test server starts with an empty data folder, so this account is new on every run.
setup('sign up through the sign-up page', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByRole('link', { name: 'Create an account' }).click();
  await page.getByLabel('Your name').fill('E2E Tester');
  await page.getByLabel('Email').fill('e2e@example.com');
  await page.getByLabel('Password', { exact: true }).fill('e2e test password');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(
    page.getByRole('heading', { name: 'Understand a codebase before you touch it' }),
  ).toBeVisible();
  await page.context().storageState({ path: AUTH_FILE });
});
