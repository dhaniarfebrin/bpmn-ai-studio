import { expect, test } from '@playwright/test';
import { FIXTURE_A, importFile, newUid, openDevice } from './cloud-helpers';

test('share link: read-only view without sign-in, nothing stored; revoke shows the error state', async ({ browser, page }) => {
  await openDevice(page, newUid(), { signedIn: true });
  await expect(page.getByTestId('cloud-share')).toHaveCount(0); // not on the server yet: nothing to share
  await importFile(page, FIXTURE_A);
  await page.getByTestId('cloud-status').click();
  await expect(page.getByTestId('cloud-status')).toContainText('Synced');

  // Shown only once the diagram is on the server (rev above 0).
  await page.getByTestId('cloud-share').click();
  await page.getByTestId('cloud-share-create').click();
  const link = await page.getByTestId('cloud-share-link').inputValue();
  expect(link).toMatch(/\/s\/[A-Za-z0-9_-]{22}$/);

  // A fresh context: no storage, no session.
  const viewerContext = await browser.newContext();
  const viewer = await viewerContext.newPage();
  const authorized: string[] = [];
  viewer.on('request', (r) => {
    if (r.headers()['authorization']) authorized.push(r.url());
  });
  await viewer.goto(link);
  await expect(viewer.getByTestId('shared-viewer')).toBeVisible();
  await expect(viewer.getByTestId('shared-canvas').locator('.djs-element').first()).toBeVisible();
  // Read-only page: no editor chrome, chat, palette or cloud controls.
  await expect(viewer.locator('textarea')).toHaveCount(0);
  await expect(viewer.locator('.djs-palette')).toHaveCount(0);
  await expect(viewer.locator('.djs-context-pad')).toHaveCount(0);
  await expect(viewer.getByTestId('cloud-sign-in')).toHaveCount(0);
  await expect(viewer.getByTestId('cloud-status')).toHaveCount(0);
  expect(await viewer.evaluate(() => localStorage.length)).toBe(0);
  expect(authorized).toEqual([]);

  // Revoke on the owner's side, then the link shows the error state.
  await page.getByTestId('cloud-share-revoke').click();
  await expect(page.getByTestId('cloud-share-message')).toContainText('no longer works');
  await viewer.reload();
  await expect(viewer.getByTestId('shared-error')).toContainText('This link does not work');
  await expect(viewer.getByTestId('shared-canvas')).toHaveCount(0);
  expect(await viewer.evaluate(() => localStorage.length)).toBe(0);
  await viewerContext.close();
});

test('share from Home: a synced diagram offers a link, an unsynced one is disabled', async ({ page }) => {
  await openDevice(page, newUid(), { signedIn: true });
  await importFile(page, FIXTURE_A);
  await page.getByTestId('cloud-status').click();
  await expect(page.getByTestId('cloud-status')).toContainText('Synced');
  await page.getByTestId('back-home').click();
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByLabel('New diagram name').fill('Local only');
  await page.getByTestId('home-new').click();
  await page.getByTestId('back-home').click();
  await expect(page.getByLabel('Share Local only')).toBeDisabled();
  await page.getByTestId('cloud-share').first().click();
  await page.getByTestId('cloud-share-create').click();
  expect(await page.getByTestId('cloud-share-link').inputValue()).toMatch(/\/s\/[A-Za-z0-9_-]{22}$/);
});
