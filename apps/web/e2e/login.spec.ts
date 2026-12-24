import { expect, test } from '@playwright/test';

// Its own account in a fresh browser: logging out must not end the session the other tests share.
test.use({ storageState: { cookies: [], origins: [] } });

test('sign up, log out, get sent to login from a deep link, log back in and land there', async ({
  page,
}, testInfo) => {
  const email = `login-${testInfo.project.name}@example.com`;
  await page.goto('/signup');
  await page.getByLabel('Your name').fill('Login Tester');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('login test password');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/$/);

  await page.getByRole('button', { name: 'Account: Login Tester' }).click();
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);

  await page.goto('/settings');
  await expect(page).toHaveURL(/\/login\?next=%2Fsettings$/);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('wrong password');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('alert')).toContainText('don’t match an account');

  await page.getByLabel('Password', { exact: true }).fill('login test password');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole('heading', { name: 'Account settings', exact: true })).toBeVisible();
});
