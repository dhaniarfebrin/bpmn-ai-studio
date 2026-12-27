import { expect, test, type Page } from '@playwright/test';
import { PARTICIPANT_SELECTOR, NESTED_LANES_FIXTURE, chatLength, openApp, send, submit, waitAssistant } from './helpers';
import { storedEval } from './storage';

const participants = (page: Page) => page.locator(PARTICIPANT_SELECTOR);

const storedGraph = (page: Page) =>
  storedEval(page, (store) => JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph);

const lastAssistant = (page: Page) =>
  storedEval(page, (store) => {
    const chat = JSON.parse(store['bpmn-studio.chat.v1'] || '[]');
    return chat[chat.length - 1]?.display as string;
  });

async function importNestedLanes(page: Page) {
  await openApp(page);
  await page.setInputFiles('input[type=file]', NESTED_LANES_FIXTURE);
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect
    .poll(async () => storedEval(page, (store) => !!store['bpmn-studio.richGraph.v2']))
    .toBe(true);
}

// System prompts the app sent to the model, in order.
function trackModelCalls(page: Page): string[] {
  const calls: string[] = [];
  page.on('request', (request) => {
    if (!request.url().endsWith('/chat/completions')) return;
    const body = request.postData() ?? '';
    // The small "is this request concrete?" check of a short prompt is not an edit call.
    if (body.includes('check a short request against an existing')) return;
    if (body.includes('small JSON edit plan')) calls.push('ops');
    else if (body.includes('BPMN 2.0 process editor')) calls.push('full');
    else calls.push('other');
  });
  return calls;
}

test('adds a pool through typed ops without a full-graph call', async ({ page }) => {
  await importNestedLanes(page);
  const calls = trackModelCalls(page);

  const before = await chatLength(page);
  await send(page, 'add an empty pool called Client');
  const review = page.getByRole('dialog');
  await expect(review).toContainText('Added pool "Client"');
  await review.getByRole('button', { name: 'Apply change' }).click();
  await waitAssistant(page, before);

  await expect(participants(page)).toHaveCount(2);
  await expect(participants(page).filter({ hasText: 'Client' })).toHaveCount(1);
  expect(calls).toEqual(['ops']);
  // Ops edit the stored graph in place, so the lanes keep their names.
  const graph = await storedGraph(page);
  expect(graph.lanes.map((lane: { name: string }) => lane.name).sort()).toEqual([
    'Approve',
    'Operations',
    'Review',
  ]);
});

test('a full-graph edit cannot rename what its scope leaves out', async ({ page }) => {
  await importNestedLanes(page);
  const calls = trackModelCalls(page);

  await submit(page, 'rename the first task to Inspect with drift');

  expect(calls).toEqual(['ops', 'full']);
  await expect(page.locator('.djs-element[data-element-id="review"]')).toContainText('Inspect');
  await expect(page.locator('.djs-element[data-element-id="approve"]')).toContainText('Approve');
  await expect(page.getByText('(drifted)')).toHaveCount(0);
  await expect(page.getByText('Drifted lane')).toHaveCount(0);
  expect(await lastAssistant(page)).toContain('Kept 2 other item(s) unchanged.');

  const graph = await storedGraph(page);
  const names = graph.elements.map((element: { name: string }) => element.name);
  expect(names).toContain('Inspect');
  expect(names).toContain('Approve');
  expect(graph.lanes.map((lane: { name: string }) => lane.name)).not.toContain('Drifted lane');
});

test('a name typed on the canvas survives a later full-graph edit', async ({ page }) => {
  await importNestedLanes(page);

  const approve = page.locator('.djs-element[data-element-id="approve"]').first();
  await approve.dblclick();
  const editor = page.locator('.djs-direct-editing-parent');
  await expect(editor).toBeVisible();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('Sign off');
  await page.locator('.djs-container svg').first().click({ position: { x: 5, y: 5 } });
  await expect(approve).toContainText('Sign off');
  await expect
    .poll(async () => storedEval(page, (store) => !!store['bpmn-studio.canvasDraft.v1']))
    .toBe(true);

  await submit(page, 'rename the first task to Inspect with drift');

  await expect(page.locator('.djs-element[data-element-id="review"]')).toContainText('Inspect');
  await expect(approve).toContainText('Sign off');
  await expect(page.getByText('(drifted)')).toHaveCount(0);

  const graph = await storedGraph(page);
  const stored = graph.elements.find((element: { id: string }) => element.id === 'approve');
  expect(stored.name).toBe('Sign off');
  expect(graph.meta.lockedNames).toContain('approve');
});
