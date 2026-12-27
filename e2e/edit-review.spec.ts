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
import { storedEval } from './storage';

test('answers a question without changing the graph', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);
  const before = await storedEval(page, (store) =>
    JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph.elements.map(
      (element: { id: string }) => element.id,
    ),
  );

  await submit(page, 'Explain the timer.');
  await expect(page.getByText('Answer ready')).toBeVisible();
  await expect
    .poll(async () =>
      storedEval(page, (store) => {
        const chat = JSON.parse(store['bpmn-studio.chat.v1'] || '[]');
        return chat[chat.length - 1]?.display ?? '';
      }),
    )
    .toContain('PT1H');
  const after = await storedEval(page, (store) =>
    JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph.elements.map(
      (element: { id: string }) => element.id,
    ),
  );
  expect(after).toEqual(before);
  await expect(page.locator('.bg-red-50')).toHaveCount(0);
});

test('reviews structural changes and applies or keeps the current diagram', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);
  const prompt = "Add a new lane called 'Legal' to the Customer pool and move 'Manual check' into it.";

  const firstBefore = await chatLength(page);
  await send(page, prompt);
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Apply structural change?');
  await expect(dialog).toContainText('Legal');
  await dialog.getByRole('button', { name: 'Keep current diagram' }).click();
  await expect(dialog).toBeHidden();
  await waitAssistant(page, firstBefore);

  let graph = await storedEval(page, (store) =>
    JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph,
  );
  expect(graph.lanes?.some((lane: { name: string }) => lane.name === 'Legal')).not.toBe(true);

  const secondBefore = await chatLength(page);
  await send(page, prompt);
  await expect(dialog).toContainText('Apply structural change?');
  await dialog.getByRole('button', { name: 'Apply change' }).click();
  await expect(dialog).toBeHidden();
  await waitAssistant(page, secondBefore);
  await expect
    .poll(async () =>
      storedEval(page, (store) => {
        const graph = JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph;
        return graph.lanes?.some((lane: { name: string }) => lane.name === 'Legal') ?? false;
      }),
    )
    .toBe(true);

  graph = await storedEval(page, (store) =>
    JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph,
  );
  const legal = graph.lanes.find((lane: { name: string }) => lane.name === 'Legal');
  expect(graph.elements.find((element: { name: string }) => element.name === 'Manual check')?.laneId).toBe(
    legal.id,
  );
});

test('applies a supported structural edit without a dialog', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  let apiCalls = 0;
  page.on('request', (request) => {
    if (request.url().includes('/v1/chat/completions')) apiCalls += 1;
  });
  await submit(page, "Add a service task named 'Notify Legal' after 'Manual check' and connect it.");
  await expect(page.getByText('BPMN diagram updated')).toBeVisible();
  await expect(page.getByTitle('Tokens used by the last request')).toHaveText('150 tok');
  // The edit, then the follow-up for the step the mock leaves with two outgoing flows.
  expect(apiCalls).toBe(2);
  await expect
    .poll(async () =>
      storedEval(page, (store) => {
        const graph = JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph;
        return graph.elements.some((element: { name: string }) => element.name === 'Notify Legal');
      }),
    )
    .toBe(true);
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.locator('.bg-red-50')).toHaveCount(0);
});

test('keeps RichGraph pool ids after a manual canvas edit', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', PARTICIPANT_MESSAGE_FIXTURE);
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect
    .poll(async () => storedEval(page, (store) => !!store['bpmn-studio.richGraph.v2']))
    .toBe(true);

  const task = page.locator('.djs-element[data-element-id="customer_task"]').first();
  await task.click();
  await page.keyboard.press('Delete');
  await expect(task).toHaveCount(0);
  await expect
    .poll(async () =>
      storedEval(page, (store) => !!store['bpmn-studio.canvasDraft.v1']),
    )
    .toBe(true);

  await submit(page, "Add a service task named 'Notify Legal' after 'Manual check' and connect it.");
  await expect(page.getByRole('dialog')).toBeHidden();

  const graph = await storedEval(page, (store) =>
    JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph,
  );
  expect(graph.pools.map((pool: { id: string }) => pool.id).sort()).toEqual([
    'pool_customer',
    'pool_supplier',
  ]);
  const crossPool = graph.flows.find(
    (flow: { id: string }) => flow.id === 'mf1',
  );
  expect(crossPool?.from).toBe('pool_customer');
});
