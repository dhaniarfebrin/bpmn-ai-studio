import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { PARTICIPANT_SELECTOR, NESTED_LANES_FIXTURE, chatLength, openApp, send, waitAssistant } from './helpers';

const participants = (page: Page) => page.locator(PARTICIPANT_SELECTOR);

const storedPools = (page: Page) =>
  page.evaluate(() => {
    const graph = JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v2') || 'null').graph;
    return (graph.pools ?? []) as { id: string; name: string; blackBox?: boolean }[];
  });

const storedLanePools = (page: Page) =>
  page.evaluate(() => {
    const graph = JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v2') || 'null').graph;
    return [...new Set((graph.lanes ?? []).map((lane: { poolId?: string }) => lane.poolId))];
  });

const diagnostics = (page: Page) =>
  page.evaluate(() => localStorage.getItem('bpmn-studio.diagnostics.v1') ?? '');

async function importNestedLanes(page: Page) {
  await openApp(page);
  await page.setInputFiles('input[type=file]', NESTED_LANES_FIXTURE);
  await expect(participants(page)).toHaveCount(1);
  await expect
    .poll(async () => page.evaluate(() => !!localStorage.getItem('bpmn-studio.richGraph.v2')))
    .toBe(true);
}

test('an empty pool added by chat is a black box: a full-width band with no lanes or shapes in it', async ({ page }) => {
  await importNestedLanes(page);

  const before = await chatLength(page);
  await send(page, 'add an empty pool named Client');
  const review = page.getByRole('dialog');
  await expect(review).toContainText('Added pool "Client"');
  await review.getByRole('button', { name: 'Apply change' }).click();
  await waitAssistant(page, before);
  await expect(participants(page)).toHaveCount(2);

  const pools = await storedPools(page);
  expect(pools.find((pool) => pool.name === 'Client')?.blackBox).toBe(true);
  // The reply held only the black box: the app stores the process pool next to it, lanes inside.
  expect(pools.map((pool) => [pool.id, !!pool.blackBox])).toEqual([['Pool_nested_lanes', false], ['pool_client', true]]);
  expect(await storedLanePools(page)).toEqual(['Pool_nested_lanes']);

  const client = await participants(page).filter({ hasText: 'Client' }).boundingBox();
  const main = await participants(page).filter({ hasNotText: 'Client' }).first().boundingBox();
  expect(client).not.toBeNull();
  expect(main).not.toBeNull();
  if (!client || !main) return;
  // As wide as the other pool, a thin band, and nothing drawn inside it.
  expect(Math.abs(client.width - main.width)).toBeLessThanOrEqual(2);
  expect(client.height).toBeLessThan(main.height / 2);
  const inside = await page.locator('g.djs-shape').evaluateAll(
    (shapes, box) =>
      shapes.filter((shape) => {
        const id = shape.getAttribute('data-element-id') ?? '';
        if (/^(Participant|pool_|Pool_)/.test(id)) return false;
        const rect = shape.getBoundingClientRect();
        const cx = rect.x + rect.width / 2;
        const cy = rect.y + rect.height / 2;
        return cx > box.x && cx < box.x + box.width && cy > box.y && cy < box.y + box.height;
      }).length,
    client,
  );
  expect(inside).toBe(0);
  expect(await diagnostics(page)).not.toContain('processRef');
});

// The user's flow: bpmn-js "Empty pool/participant" has no process behind it. Syncing the
// canvas used to fail with "participant … has no processRef", so the manual edit was lost.
test('an empty pool drawn on the canvas syncs and stays a black box through a chat edit', async ({ page }) => {
  await importNestedLanes(page);

  await page.getByTitle('Zoom Out').click();
  await page.getByTitle('Zoom Out').click();
  const pool = await participants(page).first().boundingBox();
  expect(pool).not.toBeNull();
  if (!pool) return;
  await page.locator('.djs-palette .bpmn-icon-participant').click();
  await page.mouse.move(pool.x + pool.width / 2, pool.y + pool.height + 80, { steps: 5 });
  await page.mouse.click(pool.x + pool.width / 2, pool.y + pool.height + 80);
  await expect(participants(page)).toHaveCount(2);

  // Turn the drawn pool into an empty one with the context pad's change-element menu. A new
  // pool opens its name editor, which would close the menu again: leave it first.
  await page.keyboard.press('Escape');
  await page.locator('.djs-context-pad .bpmn-icon-screw-wrench').click();
  await page.locator('.djs-popup [data-id="replace-with-collapsed-pool"]').click();
  await expect(participants(page)).toHaveCount(2);
  await expect
    .poll(async () => page.evaluate(() => !!localStorage.getItem('bpmn-studio.canvasDraft.v1')))
    .toBe(true);

  const before = await chatLength(page);
  await send(page, 'rename the empty pool to Client');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Preserve manual positions?');
  await dialog.getByRole('button', { name: 'Apply and preserve positions' }).click();
  await waitAssistant(page, before);
  await expect(participants(page)).toHaveCount(2);
  await expect(participants(page).filter({ hasText: 'Client' })).toHaveCount(1);

  const pools = await storedPools(page);
  expect(pools.find((pool) => pool.name === 'Client')?.blackBox).toBe(true);
  const log = await diagnostics(page);
  expect(log).not.toContain('has no processRef');
  expect(log).not.toContain('Manual canvas sync failed');
});

// The pool for the process used to exist only in render and compare. The first manual edit then
// found a pool the stored graph lacked and reconciled it in as a second pool.
test('a manual edit after adding a black box keeps the stored process pool', async ({ page }) => {
  await importNestedLanes(page);
  const before = await chatLength(page);
  await send(page, 'add an empty pool named Client');
  await page.getByRole('dialog').getByRole('button', { name: 'Apply change' }).click();
  await waitAssistant(page, before);
  await expect(participants(page)).toHaveCount(2);

  const task = page.locator('g.djs-shape[data-element-id="review"]').first();
  const box = await task.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(async () => page.evaluate(() => !!localStorage.getItem('bpmn-studio.canvasDraft.v1')))
    .toBe(true);

  const next = await chatLength(page);
  await send(page, 'rename the pool Client to Customer');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Preserve manual positions?');
  await dialog.getByRole('button', { name: 'Apply and preserve positions' }).click();
  await waitAssistant(page, next);

  const pools = await storedPools(page);
  expect(pools.map((pool) => [pool.id, pool.name])).toEqual([
    ['Pool_nested_lanes', 'nested-lanes'],
    ['pool_client', 'Customer'],
  ]);
  expect(await storedLanePools(page)).toEqual(['Pool_nested_lanes']);
});

// A file whose participants are all black boxes has no process. It used to fail with
// "no bpmn:process found"; now it imports as two bands and a message flow between them.
test('a file of black boxes only imports and renders as stacked bands without a warning', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', path.resolve('e2e/fixtures/black-boxes-only.bpmn'));
  // The file's own participant ids (P1, P2) are kept on the canvas.
  const bands = page.locator('g.djs-shape[data-element-id="P1"], g.djs-shape[data-element-id="P2"]');
  await expect(bands).toHaveCount(2);
  await expect
    .poll(async () => page.evaluate(() => !!localStorage.getItem('bpmn-studio.richGraph.v2')))
    .toBe(true);

  const pools = await storedPools(page);
  expect(pools.map((pool) => [pool.name, !!pool.blackBox])).toEqual([['Shop', true], ['Client', true]]);
  const first = await page.locator('g.djs-shape[data-element-id="P1"]').boundingBox();
  const second = await page.locator('g.djs-shape[data-element-id="P2"]').boundingBox();
  expect(first && second && first.y + first.height <= second.y + 1).toBe(true);
  if (first && second) expect(Math.abs(first.width - second.width)).toBeLessThanOrEqual(2);
  await expect(page.locator('g.djs-connection[data-element-id="m1"]')).toHaveCount(1);
  await expect(page.locator('.bg-amber-50')).toHaveCount(0);
  await expect(page.locator('.bg-red-50')).toHaveCount(0);
  expect(await diagnostics(page)).not.toContain('no bpmn:process');
});
