import { expect, test } from '@playwright/test';
import { MARKER_KEY, readStored, seedEntries, seedLocalStorageOnce } from './idbHelpers';

test('when IndexedDB cannot be opened after a migration the app shows the blocking screen, not a stale copy', async ({ page }) => {
  await seedLocalStorageOnce(page, seedEntries());
  await page.goto('/');
  await expect(page.locator('.djs-element[data-element-id="Start_Order"]')).toHaveCount(1);
  await expect.poll(() => readStored(page, MARKER_KEY)).not.toBeNull();

  // Added after the first load, so it applies from the reload on.
  await page.addInitScript(() => {
    indexedDB.open = () => {
      throw new DOMException('blocked for the test', 'SecurityError');
    };
  });
  await page.reload();

  await expect(page.getByTestId('storage-blocked')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reload' })).toBeVisible();
  await expect(page.locator('.djs-container')).toHaveCount(0);
  await expect(page.locator('textarea[placeholder^="Describe"]')).toHaveCount(0);
});
