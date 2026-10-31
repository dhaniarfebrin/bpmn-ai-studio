import { test, expect } from '@playwright/test';
import {
  PARTICIPANT_MESSAGE_FIXTURE,
  chatLength,
  importCoverage,
  openApp,
  send,
  submit,
  waitAssistant,
} from './helpers';

test('preserves a manual shape move through an incremental apply', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  const shape = page.locator('.djs-element[data-element-id="manual"]').first();
  const before = await shape.boundingBox();
  expect(before).not.toBeNull();
  if (!before) return;

  // The move is 60 x 70 in diagram units: the canvas width (and so the zoom) depends on the Assistant sheet.
  const zoom = Number((await page.getByTestId('zoom-toolbar').getByText(/^\d+%$/).innerText()).replace('%', '')) / 100;
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  // A move that leaves room: the new task is placed without regard to existing edges, and an edge
  // through it would make the layout policy lay the diagram out afresh instead of keeping this move.
  await page.mouse.move(
    before.x + before.width / 2 + 60 * zoom,
    before.y + before.height / 2 + 70 * zoom,
    { steps: 12 },
  );
  await page.mouse.up();
  await page.waitForTimeout(300);

  const moved = await shape.boundingBox();
  expect(moved).not.toBeNull();
  if (!moved) return;
  expect(Math.abs(moved.y - before.y)).toBeGreaterThan(20);

  await submit(page, "Add a service task named 'Notify Legal' after 'Manual check' and connect it.");
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const graph = JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v2') || 'null').graph;
        return graph.elements.some((element: { name: string }) => element.name === 'Notify Legal');
      }),
    )
    .toBe(true);

  const after = await shape.boundingBox();
  expect(after).not.toBeNull();
  if (!after) return;
  expect(Math.abs(after.x - moved.x)).toBeLessThan(5);
  expect(Math.abs(after.y - moved.y)).toBeLessThan(5);
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('preserves a manual move when adding a boundary event incrementally', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  const shape = page.locator('.djs-element[data-element-id="manual"]').first();
  const before = await shape.boundingBox();
  expect(before).not.toBeNull();
  if (!before) return;
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2 + 100, before.y + before.height / 2 + 30, {
    steps: 10,
  });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const moved = await shape.boundingBox();
  expect(moved).not.toBeNull();
  if (!moved) return;

  await submit(page, "Add an error boundary to 'Manual check'.");
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const graph = JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v2') || 'null').graph;
        return graph.elements.some((element: { id: string }) => element.id === 'boundary_new');
      }),
    )
    .toBe(true);
  await expect(page.locator('.bg-red-50')).toHaveCount(0);

  const after = await shape.boundingBox();
  expect(after).not.toBeNull();
  if (!after) return;
  expect(Math.abs(after.x - moved.x)).toBeLessThan(5);
  expect(Math.abs(after.y - moved.y)).toBeLessThan(5);
});

test('preserves a manual move when adding an annotation incrementally', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  const shape = page.locator('.djs-element[data-element-id="manual"]').first();
  const before = await shape.boundingBox();
  expect(before).not.toBeNull();
  if (!before) return;
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2 + 90, before.y + before.height / 2 + 20, {
    steps: 10,
  });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const moved = await shape.boundingBox();
  expect(moved).not.toBeNull();
  if (!moved) return;

  await submit(page, "Add a note annotation to 'Manual check'.");
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const graph = JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v2') || 'null').graph;
        return graph.elements.some((element: { id: string }) => element.id === 'note_new');
      }),
    )
    .toBe(true);
  await expect(page.locator('.bg-red-50')).toHaveCount(0);

  const after = await shape.boundingBox();
  expect(after).not.toBeNull();
  if (!after) return;
  expect(Math.abs(after.x - moved.x)).toBeLessThan(5);
  expect(Math.abs(after.y - moved.y)).toBeLessThan(5);
});

test('adds a timer boundary incrementally and preserves a manual move', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  const shape = page.locator('.djs-element[data-element-id="manual"]').first();
  const before = await shape.boundingBox();
  expect(before).not.toBeNull();
  if (!before) return;
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2 + 110, before.y + before.height / 2 + 25, {
    steps: 10,
  });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const moved = await shape.boundingBox();
  expect(moved).not.toBeNull();
  if (!moved) return;

  await submit(page, "Add a timer boundary to 'Manual check'.");
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const graph = JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v2') || 'null').graph;
        const boundary = graph.elements.find(
          (element: { id: string }) => element.id === 'boundary_timer',
        );
        return boundary?.timer?.value ?? null;
      }),
    )
    .toBe('PT1H');
  await expect(page.locator('.bg-amber-50')).toHaveCount(0);

  const after = await shape.boundingBox();
  expect(after).not.toBeNull();
  if (!after) return;
  expect(Math.abs(after.x - moved.x)).toBeLessThan(5);
  expect(Math.abs(after.y - moved.y)).toBeLessThan(5);
});

test('does not silently discard a manual move on a full-import fallback', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  const shape = page.locator('.djs-element[data-element-id="manual"]').first();
  const before = await shape.boundingBox();
  expect(before).not.toBeNull();
  if (!before) return;
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2 + 170, before.y + before.height / 2 + 45, {
    steps: 12,
  });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const moved = await shape.boundingBox();
  expect(moved).not.toBeNull();
  if (!moved) return;

  await send(page, "Add a new lane called 'Legal' to the Customer pool and move 'Manual check' into it.");
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Apply structural change?');
  await dialog.getByRole('button', { name: 'Apply change' }).click();

  await expect(dialog).toContainText('Discard manual canvas edits?');
  await dialog.getByRole('button', { name: 'Keep manual edits' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Manual canvas edits were kept', { exact: false })).toBeVisible();

  const after = await shape.boundingBox();
  expect(after).not.toBeNull();
  if (!after) return;
  expect(Math.abs(after.x - moved.x)).toBeLessThan(5);
  expect(Math.abs(after.y - moved.y)).toBeLessThan(5);

  const lanes = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v2') || 'null').graph.lanes?.map(
      (lane: { name: string }) => lane.name,
    ),
  );
  expect(lanes?.includes('Legal')).not.toBe(true);
});

test('applies data-store, group, loop and conditional creates incrementally', async ({
  page,
}) => {
  await openApp(page);
  await importCoverage(page);
  // A diagram never arranged by hand is laid out afresh on a structural edit; arranged ones are patched in place.
  await page.evaluate(() => localStorage.setItem('bpmn-studio.arranged.v1', '1'));

  const beforeChat = await chatLength(page);
  await send(page, 'Add extended artifacts.');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Apply structural change?');
  await dialog.getByRole('button', { name: 'Apply change' }).click();
  await waitAssistant(page, beforeChat);
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.locator('.bg-red-50')).toHaveCount(0);
  await expect(page.locator('.bg-amber-50')).toHaveCount(0);

  const graph = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v2') || 'null').graph,
  );
  const byId = new Map(
    graph.elements.map((element: { id: string }) => [element.id, element]),
  );
  expect(byId.get('store_billing')?.type).toBe('bpmn:DataStoreReference');
  expect(byId.get('group_review')?.type).toBe('bpmn:Group');
  expect(byId.get('task_retry_payment')?.loop).toEqual({
    type: 'standard',
    testBefore: true,
    maximum: 3,
  });
  expect(byId.get('event_check_stock')?.attributes?.condition).toBe('stock > 0');

  await expect(page.locator('.djs-element[data-element-id="store_billing"]')).toHaveCount(1);
  await expect(page.locator('.djs-element[data-element-id="group_review"]')).toHaveCount(1);
});

test('adds a cross-pool message flow incrementally', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', PARTICIPANT_MESSAGE_FIXTURE);
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect
    .poll(async () => page.evaluate(() => !!localStorage.getItem('bpmn-studio.richGraph.v2')))
    .toBe(true);

  const beforeChat = await chatLength(page);
  await send(page, 'Add a message flow back to Customer.');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Apply structural change?');
  await dialog.getByRole('button', { name: 'Apply change' }).click();
  await waitAssistant(page, beforeChat);

  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.locator('.bg-amber-50')).toHaveCount(0);
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const graph = JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v2') || 'null').graph;
        const flow = graph.flows.find((item: { id: string }) => item.id === 'mf_new');
        return flow ? `${flow.kind}:${flow.from}:${flow.to}` : null;
      }),
    )
    .toBe('message:supplier_receive:pool_customer');
});
