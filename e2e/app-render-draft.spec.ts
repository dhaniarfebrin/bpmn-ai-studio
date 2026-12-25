import { test, expect, type Page } from '@playwright/test';
import { importCoverage, openApp, send } from './helpers';
import { readKey, storedEval } from './storage';

const DRAFT_KEY = 'bpmn-studio.canvasDraft.v1';

// Records every write to the draft key: a draft the app writes and clears again
// within one render would otherwise go unseen.
async function spyDraftWrites(page: Page) {
  await page.addInitScript((key) => {
    const w = window as unknown as { __draftWrites: string[] };
    w.__draftWrites = [];
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k === key) w.__draftWrites.push(v);
      return setItem.call(this, k, v);
    };
    // With IndexedDB the draft is a `put` on the `kv` store.
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value: unknown, k?: IDBValidKey) {
      if (k === key) w.__draftWrites.push(String(value));
      return put.call(this, value, k);
    };
  }, DRAFT_KEY);
}

const draftWrites = (page: Page) =>
  page.evaluate(() => (window as unknown as { __draftWrites: string[] }).__draftWrites.length);
const hasDraft = (page: Page, key = DRAFT_KEY) =>
  readKey(page, key).then((value) => value !== null);

test('an import and an AI render never write a manual draft', async ({ page }) => {
  await spyDraftWrites(page);
  await openApp(page);
  await importCoverage(page);
  await page.waitForTimeout(800);
  expect(await draftWrites(page), 'writes after import').toBe(0);

  await send(page, "Add a new lane called 'Legal' to the Customer pool and move 'Manual check' into it.");
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Apply structural change?');
  await dialog.getByRole('button', { name: 'Apply change' }).click();
  await expect(dialog).toBeHidden();
  await expect
    .poll(async () =>
      storedEval(page, (store) =>
        JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph.lanes?.some(
          (lane: { name: string }) => lane.name === 'Legal',
        ),
      ),
    )
    .toBe(true);
  await page.waitForTimeout(800);
  expect(await draftWrites(page), 'writes after AI render').toBe(0);
  expect(await hasDraft(page), 'draft stored after AI render').toBe(false);
});

test('a reload render does not write a manual draft', async ({ page, context }) => {
  await openApp(page);
  await importCoverage(page);

  // A new page has no init script, so it boots from storage like a reload.
  const reloaded = await context.newPage();
  await spyDraftWrites(reloaded);
  await reloaded.goto('/');
  await expect(reloaded.locator('.djs-element[data-element-id="manual"]').first()).toBeVisible();
  await reloaded.waitForTimeout(800);
  expect(await draftWrites(reloaded), 'writes after reload').toBe(0);
  expect(await hasDraft(reloaded), 'draft stored after reload').toBe(false);
  await reloaded.close();
});
