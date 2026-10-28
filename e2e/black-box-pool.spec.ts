import { expect, test, type Page } from '@playwright/test';
import { NESTED_LANES_FIXTURE, chatLength, openApp, send, waitAssistant } from './helpers';

const participants = (page: Page) => page.locator('g.djs-shape[data-element-id^="Participant"]');

const storedPools = (page: Page) =>
  page.evaluate(() => {
    const graph = JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph;
    return (graph.pools ?? []) as { id: string; name: string; blackBox?: boolean }[];
  });

const diagnostics = (page: Page) =>
  page.evaluate(() => localStorage.getItem('bpmn-studio.diagnostics.v1') ?? '');

async function importNestedLanes(page: Page) {
  await openApp(page);
  await page.setInputFiles('input[type=file]', NESTED_LANES_FIXTURE);
  await expect(participants(page)).toHaveCount(1);
  await expect
    .poll(async () => page.evaluate(() => !!localStorage.getItem('bpmn-studio.richGraph.v1')))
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
        if ((shape.getAttribute('data-element-id') ?? '').startsWith('Participant')) return false;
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
