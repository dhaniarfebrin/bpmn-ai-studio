import { expect, test } from '@playwright/test';
import { newUid, openDevice } from './cloud-helpers';

test('signed out: the landing; /app and /d/<id> send the visitor back to it', async ({ page }) => {
  await openDevice(page, newUid());
  await expect(page.getByTestId('landing')).toBeVisible();
  await page.goto('/app');
  await expect(page.getByTestId('landing')).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/d/default');
  await expect(page.getByTestId('landing')).toBeVisible();
  await expect(page.locator('textarea')).toHaveCount(0);
});

test('sign in lands on Home; a new diagram opens the workspace; the back arrow returns to Home', async ({ page }) => {
  await openDevice(page, newUid());
  await page.getByTestId('landing-sign-in').click();
  await expect(page.getByTestId('home')).toBeVisible();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByTestId('diagram-card')).toHaveCount(1);

  await page.getByLabel('New diagram name').fill('Refunds');
  await page.getByTestId('home-new').click();
  await expect(page).toHaveURL(/\/d\/[A-Za-z0-9._-]+$/);
  await expect(page.locator('textarea[placeholder^="Describe"]')).toBeVisible();

  await page.getByTestId('back-home').click();
  await expect(page.getByTestId('home')).toBeVisible();
  await expect(page.getByTestId('diagram-card')).toHaveCount(2);
  await expect(page.getByText('Refunds')).toBeVisible();
});

test('reload on /d/<id> stays on that diagram; an unknown id goes to Home; "/" when signed in goes to Home', async ({ page }) => {
  await openDevice(page, newUid(), { signedIn: true, path: '/app' });
  await page.getByLabel('New diagram name').fill('Keep me');
  await page.getByTestId('home-new').click();
  await expect(page.locator('textarea[placeholder^="Describe"]')).toBeVisible();
  const url = page.url();
  await page.reload();
  await expect(page.locator('textarea[placeholder^="Describe"]')).toBeVisible();
  expect(page.url()).toBe(url);

  await page.goto('/d/does-not-exist');
  await expect(page.getByTestId('home')).toBeVisible();
  await expect(page).toHaveURL(/\/app$/);

  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
});

test('signing out from Home returns to the landing', async ({ page }) => {
  await openDevice(page, newUid(), { signedIn: true, path: '/app' });
  await page.getByTestId('home-sign-out').click();
  await expect(page.getByTestId('landing')).toBeVisible();
});
