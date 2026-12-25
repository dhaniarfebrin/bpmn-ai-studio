import { test, expect, type Page } from '@playwright/test';
import { importCoverage, openApp, submit } from './helpers';
import { readKey, storedEval } from './storage';

type Graph = {
  elements: Array<{ id: string; type: string }>;
  flows: Array<{ id: string; from: string; to: string }>;
};

// The new step goes between two neighbours that sit side by side: no room for it in their rows.
const INSERT_TIGHT = "Insert Check Quota between 'Send notice' and 'Wait'.";
// After the last event has been dragged away there is room.
const INSERT_ROOM = "Insert Check Quota between 'Wait' and 'Done'.";
const NOTE = 'Layout was tidied because the change did not fit the current arrangement.';
const ARRANGED_KEY = 'bpmn-studio.arranged.v1';

const readGraph = (page: Page) =>
  storedEval(page, 
    (store) => JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph,
  ) as Promise<Graph>;
const flowTarget = async (page: Page, id: string) =>
  (await readGraph(page)).flows.find((flow) => flow.id === id)?.to;
// '1' arranged by hand; '0' (or no key yet) the app's layout.
const arranged = (page: Page) => readKey(page, ARRANGED_KEY).then((value) => value === '1');
const box = (page: Page, id: string) =>
  page.locator(`g.djs-shape[data-element-id="${id}"]`).first().boundingBox();
const diagnostics = (page: Page) =>
  storedEval(page, (store) => store['bpmn-studio.diagnostics.v1'] ?? '');
const lastReply = async (page: Page) =>
  storedEval(page, (store) => {
    const chat = JSON.parse(store['bpmn-studio.chat.v1'] || '[]');
    return chat[chat.length - 1]?.display as string;
  });

async function drag(page: Page, id: string, dx: number, dy: number) {
  const before = await box(page, id);
  expect(before).not.toBeNull();
  if (!before) throw new Error(`no shape ${id}`);
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2 + dx, before.y + before.height / 2 + dy, {
    steps: 12,
  });
  await page.mouse.up();
  await page.waitForTimeout(400);
  return before;
}

async function expectNoOverlap(page: Page, graph: Graph) {
  // Boundary events sit on their host by design.
  const ids = graph.elements.filter((element) => element.type !== 'bpmn:BoundaryEvent').map((e) => e.id);
  const placed: Array<[string, NonNullable<Awaited<ReturnType<typeof box>>>]> = [];
  for (const id of ids) {
    const found = await box(page, id);
    if (found) placed.push([id, found]);
  }
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      const [idA, a] = placed[i];
      const [idB, b] = placed[j];
      const overlaps =
        a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;
      expect(overlaps, `${idA} overlaps ${idB}`).toBe(false);
    }
  }
}

test('a diagram never arranged by hand is laid out afresh when a step is inserted', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);
  expect(await arranged(page)).toBe(false);

  await submit(page, INSERT_TIGHT);
  await expect(page.getByRole('dialog')).toBeHidden();

  const graph = await readGraph(page);
  expect(await flowTarget(page, 'f4')).toBe('task_quota');
  expect(graph.flows.some((flow) => flow.from === 'task_quota' && flow.to === 'timer')).toBe(true);
  await expectNoOverlap(page, graph);
  const inserted = await box(page, 'task_quota');
  const upstream = await box(page, 'send');
  expect(inserted).not.toBeNull();
  expect(upstream).not.toBeNull();
  if (inserted && upstream) expect(inserted.x).toBeGreaterThan(upstream.x);
  expect(await arranged(page)).toBe(false);
  // A fresh layout is not an incremental replay, so nothing fell back; and nothing to explain.
  expect(await diagnostics(page)).not.toContain('Incremental apply');
  expect(await lastReply(page)).not.toContain(NOTE);
});

test('a diagram arranged by hand keeps its arrangement when the inserted step fits', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  await drag(page, 'end', 300, 0);
  await expect.poll(() => arranged(page)).toBe(true);
  const moved = await box(page, 'end');
  expect(moved).not.toBeNull();
  if (!moved) return;

  await submit(page, INSERT_ROOM);
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect.poll(() => flowTarget(page, 'f5')).toBe('task_quota');

  const after = await box(page, 'end');
  expect(after).not.toBeNull();
  if (!after) return;
  expect(Math.abs(after.x - moved.x)).toBeLessThan(5);
  expect(Math.abs(after.y - moved.y)).toBeLessThan(5);
  // The reconnected flow was replayed in place: no fallback, no skipped replay.
  expect(await diagnostics(page)).not.toContain('Incremental apply');
  expect(await lastReply(page)).not.toContain(NOTE);
  // The arrangement is still the user's.
  expect(await arranged(page)).toBe(true);
});

test('a diagram arranged by hand is laid out afresh, and says so, when the step does not fit', async ({
  page,
}) => {
  await openApp(page);
  await importCoverage(page);

  await drag(page, 'manual', 60, 70);
  await expect.poll(() => arranged(page)).toBe(true);

  await submit(page, INSERT_TIGHT);
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect.poll(() => flowTarget(page, 'f4')).toBe('task_quota');

  await expect.poll(() => lastReply(page)).toContain(NOTE);
  await expectNoOverlap(page, await readGraph(page));
  // The layout is the app's again.
  expect(await arranged(page)).toBe(false);
});

test('Tidy layout re-lays out the diagram, and Undo brings the arrangement back', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  const before = await drag(page, 'manual', 60, 70);
  await expect.poll(() => arranged(page)).toBe(true);

  await page.getByRole('button', { name: 'Tidy layout' }).click();

  await expect.poll(() => arranged(page)).toBe(false);
  await expect(page.getByText('Tidied the layout. The process itself is unchanged.')).toBeVisible();
  await expect
    .poll(async () => (await box(page, 'manual'))?.y ?? 999)
    .toBeLessThan(before.y + 5);
  expect((await readGraph(page)).elements.length).toBe(8);
  // A programmatic render never counts as the user's arrangement.
  await page.waitForTimeout(600);
  expect(await arranged(page)).toBe(false);

  await page.getByRole('button', { name: /^Undo last AI change/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Restore diagram' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect
    .poll(async () => (await box(page, 'manual'))?.y ?? 0)
    .toBeGreaterThan(before.y + 20);
});
