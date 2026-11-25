import { expect, test } from '@playwright/test';
import { CHAT_KEY, GRAPH_KEY, MARKER_KEY, WORKSPACE_KEY, readStored, seedEntries, seedLocalStorageOnce } from './idbHelpers';

test('a localStorage profile is copied to IndexedDB, kept in localStorage and still loads after a reload', async ({ page }) => {
  const seed = seedEntries();
  await seedLocalStorageOnce(page, seed);
  await page.goto('/');
  await expect(page.locator('.djs-element[data-element-id="Start_Order"]')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Open diagrams' })).toContainText('Order process');

  for (const key of [GRAPH_KEY, `${GRAPH_KEY}@d9k2x1ab`, CHAT_KEY, WORKSPACE_KEY]) {
    await expect.poll(() => readStored(page, key)).toBe(seed[key]);
  }
  const marker = JSON.parse((await readStored(page, MARKER_KEY)) ?? 'null');
  expect(marker).toMatchObject({ version: 1, from: 'localStorage' });
  expect(marker.count).toBeGreaterThanOrEqual(4);

  // The localStorage copy is kept as it was (it is the downgrade path).
  const local = await page.evaluate((keys) => keys.map((key) => localStorage.getItem(key)), Object.keys(seed));
  expect(local).toEqual(Object.values(seed));
  await expect(page.getByTestId('storage-migrate-notice')).toHaveCount(0);

  await page.reload();
  await expect(page.locator('.djs-element[data-element-id="Start_Order"]')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Open diagrams' })).toContainText('Order process');
  await expect(page.getByTestId('storage-migrate-notice')).toHaveCount(0);
  expect(JSON.parse((await readStored(page, MARKER_KEY)) ?? 'null').at).toBe(marker.at);
});
