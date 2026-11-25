import { expect, test } from '@playwright/test';
import { FIXTURE } from '../helpers';
import { MARKER_KEY, readStored, seedEntries, seedLocalStorageOnce } from './idbHelpers';

test('the "changes are not being saved" notice shows when IndexedDB writes keep failing', async ({ page }) => {
  await seedLocalStorageOnce(page, seedEntries());
  await page.goto('/');
  await expect(page.locator('.djs-element[data-element-id="Start_Order"]')).toHaveCount(1);
  await expect.poll(() => readStored(page, MARKER_KEY)).not.toBeNull();
  await expect(page.locator('[data-testid^="storage-notice-"]')).toHaveCount(0);

  // After boot, every write transaction of the app fails (the flush retries three times, then health is 'failed').
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('write refused for the test', 'DataError');
    };
  });
  await page.setInputFiles('input[type=file]', FIXTURE);
  await expect(page.locator('.djs-element[data-element-id="timer"]')).toHaveCount(1);

  const notice = page.locator('[data-testid^="storage-notice-"]').first();
  await expect(notice).toBeInViewport({ ratio: 1, timeout: 15_000 });
  await expect(notice).toContainText('Changes are not being saved on this device');
});
