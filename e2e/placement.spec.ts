import { test, expect } from '@playwright/test';
import { importCoverage, openApp, submit } from './helpers';
import { storedEval } from './storage';

type GraphShape = {
  elements: Array<{ id: string; type: string; name: string; loop?: { type: string } }>;
  flows: Array<{ from: string; to: string }>;
};

const readGraph = (page: import('@playwright/test').Page) =>
  storedEval(page, 
    (store) => JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph,
  ) as Promise<GraphShape>;

const box = (page: import('@playwright/test').Page, id: string) =>
  page.locator(`g.djs-shape[data-element-id="${id}"]`).first().boundingBox();

test('places a new task next to its source', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  await submit(page, 'Add Notify Legal');
  await expect(page.getByRole('dialog')).toBeHidden();

  const graph = await readGraph(page);
  const source = graph.flows.find((flow) => flow.to === 'task_notify_legal')?.from;
  expect(source).toBeDefined();

  const created = await box(page, 'task_notify_legal');
  const anchor = await box(page, source as string);
  expect(created).not.toBeNull();
  expect(anchor).not.toBeNull();
  if (!created || !anchor) return;
  expect(created.x).toBeGreaterThanOrEqual(anchor.x + anchor.width - 1);

  // Groups and annotations may legitimately overlap flow nodes.
  const others = graph.elements.filter(
    (element) =>
      element.id !== 'task_notify_legal' &&
      element.type !== 'bpmn:Group' &&
      element.type !== 'bpmn:TextAnnotation',
  );
  for (const other of others) {
    const otherBox = await box(page, other.id);
    if (!otherBox) continue;
    const overlaps =
      created.x < otherBox.x + otherBox.width - 1 &&
      otherBox.x < created.x + created.width - 1 &&
      created.y < otherBox.y + otherBox.height - 1 &&
      otherBox.y < created.y + created.height - 1;
    expect(overlaps, `overlaps ${other.id}`).toBe(false);
  }
});

test('updates a loop marker in place', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  const shape = page.locator('g.djs-shape[data-element-id="manual"]').first();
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
  expect(Math.abs(moved.x - before.x)).toBeGreaterThan(20);

  await submit(page, "Make 'Manual check' a loop");
  await expect
    .poll(async () => (await readGraph(page)).elements.find((e) => e.id === 'manual')?.loop?.type)
    .toBe('standard');
  await expect(page.getByRole('dialog')).toBeHidden();

  const after = await shape.boundingBox();
  expect(after).not.toBeNull();
  if (!after) return;
  expect(Math.abs(after.x - moved.x)).toBeLessThan(5);
  expect(Math.abs(after.y - moved.y)).toBeLessThan(5);

  const diagnostics = await storedEval(page, (store) =>
    (store['bpmn-studio.diagnostics.v1'] ?? null),
  );
  expect(diagnostics ?? '').not.toContain('Incremental apply fallback');
});

test('keeps a new boundary event on its host after its successor was moved', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  const end = page.locator('g.djs-shape[data-element-id="end"]').first();
  const endBefore = await end.boundingBox();
  expect(endBefore).not.toBeNull();
  if (!endBefore) return;
  await page.mouse.move(endBefore.x + endBefore.width / 2, endBefore.y + endBefore.height / 2);
  await page.mouse.down();
  await page.mouse.move(endBefore.x + endBefore.width / 2, endBefore.y + endBefore.height / 2 + 160, {
    steps: 12,
  });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const endMoved = await end.boundingBox();
  expect(endMoved).not.toBeNull();
  if (!endMoved) return;
  expect(Math.abs(endMoved.y - endBefore.y)).toBeGreaterThan(40);

  await submit(page, "Add a boundary with a path from 'Manual check'");
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect
    .poll(async () => (await readGraph(page)).elements.some((e) => e.id === 'boundary_path'))
    .toBe(true);

  const host = await box(page, 'manual');
  const boundary = await box(page, 'boundary_path');
  expect(host).not.toBeNull();
  expect(boundary).not.toBeNull();
  if (!host || !boundary) return;
  const cx = boundary.x + boundary.width / 2;
  const cy = boundary.y + boundary.height / 2;
  expect(cx).toBeGreaterThanOrEqual(host.x - 2);
  expect(cx).toBeLessThanOrEqual(host.x + host.width + 2);
  expect(cy).toBeGreaterThanOrEqual(host.y - 2);
  expect(cy).toBeLessThanOrEqual(host.y + host.height + 2);

  const diagnostics = await storedEval(page, (store) =>
    (store['bpmn-studio.diagnostics.v1'] ?? null),
  );
  expect(diagnostics ?? '').not.toContain('Incremental apply fallback');
});
