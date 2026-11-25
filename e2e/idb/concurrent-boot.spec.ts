import { expect, test, type Page } from '@playwright/test';
import { MARKER_KEY, readStored, seedEntries, seedLocalStorageOnce } from './idbHelpers';

const START = '.djs-element[data-element-id="Start_Order"]';
const STALE = 'This diagram changed in another tab';

async function expectNoStaleDialog(pages: Page[]) {
  for (const p of pages) await expect(p.locator(START)).toHaveCount(1);
  // Give any late announcement time to arrive.
  await pages[0].waitForTimeout(1500);
  for (const p of pages) await expect(p.getByRole('dialog').filter({ hasText: STALE })).toHaveCount(0);
}

test('two tabs booting a profile that is not migrated yet show no stale-tab dialog', async ({ context, page }) => {
  const seed = seedEntries();
  await seedLocalStorageOnce(page, seed);
  const other = await context.newPage();
  await seedLocalStorageOnce(other, seed);
  await Promise.all([page.goto('/'), other.goto('/')]);
  await expectNoStaleDialog([page, other]);
});

test('two tabs booting an already migrated profile show no stale-tab dialog', async ({ context, page }) => {
  const seed = seedEntries();
  await seedLocalStorageOnce(page, seed);
  await page.goto('/');
  await expect(page.locator(START)).toHaveCount(1);
  await expect.poll(() => readStored(page, MARKER_KEY)).not.toBeNull();
  const other = await context.newPage();
  await Promise.all([page.reload(), other.goto('/')]);
  await expectNoStaleDialog([page, other]);
});

test('three tabs booting at once show no stale-tab dialog', async ({ context, page }) => {
  const seed = seedEntries();
  await seedLocalStorageOnce(page, seed);
  const b = await context.newPage();
  const c = await context.newPage();
  await seedLocalStorageOnce(b, seed);
  await seedLocalStorageOnce(c, seed);
  await Promise.all([page.goto('/'), b.goto('/'), c.goto('/')]);
  await expectNoStaleDialog([page, b, c]);
});
