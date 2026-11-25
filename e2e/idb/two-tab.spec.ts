import { expect, test } from '@playwright/test';
import { FIXTURE } from '../helpers';
import { GRAPH_KEY, MARKER_KEY, readStored, seedEntries, seedLocalStorageOnce } from './idbHelpers';

test('an edit in one tab reaches the other tab after a reload, and the profile is migrated once', async ({ context, page }) => {
  const seed = seedEntries();
  await seedLocalStorageOnce(page, seed);
  await page.goto('/');
  await expect(page.locator('.djs-element[data-element-id="Start_Order"]')).toHaveCount(1);
  await expect.poll(() => readStored(page, MARKER_KEY)).not.toBeNull();
  // The second tab opens once the first has migrated (two tabs booting at the very same moment are covered by the unit tests).
  const other = await context.newPage();
  await other.goto('/');
  await expect(page.locator('.djs-element[data-element-id="Start_Order"]')).toHaveCount(1);
  await expect(other.locator('.djs-element[data-element-id="Start_Order"]')).toHaveCount(1);

  // One marker, whichever tab got the lock.
  await expect.poll(() => readStored(page, MARKER_KEY)).not.toBeNull();
  const marker = await readStored(page, MARKER_KEY);
  expect(await readStored(other, MARKER_KEY)).toBe(marker);
  expect(JSON.parse(marker!).count).toBeGreaterThanOrEqual(4);

  // Tab A imports a file over the open diagram.
  await page.setInputFiles('input[type=file]', FIXTURE);
  await expect(page.locator('.djs-element[data-element-id="timer"]')).toHaveCount(1);
  await expect.poll(async () => (await readStored(page, GRAPH_KEY)) !== seed[GRAPH_KEY]).toBe(true);

  await other.reload();
  await expect(other.locator('.djs-element[data-element-id="timer"]')).toHaveCount(1);
  expect(await readStored(other, MARKER_KEY)).toBe(marker);
});
