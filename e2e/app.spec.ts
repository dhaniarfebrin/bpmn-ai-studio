import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';

const FIXTURE = path.resolve('e2e/fixtures/coverage-valid.bpmn');
const NESTED_BOUNDARY_FIXTURE = path.resolve('e2e/fixtures/nested-boundary.bpmn');
const TRANSACTION_FIXTURE = path.resolve('e2e/fixtures/transaction.bpmn');
const EVENT_SUBPROCESS_FIXTURE = path.resolve('e2e/fixtures/event-subprocess.bpmn');
const PARTICIPANT_MESSAGE_FIXTURE = path.resolve('e2e/fixtures/participant-message.bpmn');
const NESTED_LANES_FIXTURE = path.resolve('e2e/fixtures/nested-lanes.bpmn');
const MOCK_BASE_URL = `http://127.0.0.1:${process.env.MOCK_LLM_PORT || 4321}/v1`;

async function openApp(page: Page) {
  await page.addInitScript((baseUrl) => {
    localStorage.setItem(
      'bpmn-ai-storage',
      JSON.stringify({
        state: {
          provider: 'router',
          apiKey: 'test-key',
          isConfigured: true,
          hasAcknowledgedPrivacy: true,
          propertiesPanelCollapsed: true,
          availableModels: [],
          routerBaseUrl: baseUrl,
          routerModels: [{ id: 'mock', label: 'Mock' }],
        },
        version: 0,
      }),
    );
    localStorage.removeItem('bpmn-studio.richGraph.v1');
    localStorage.removeItem('bpmn-studio.chat.v1');
  }, MOCK_BASE_URL);
  await page.goto('/');
  await expect(page.locator('textarea[placeholder^="Describe"]')).toBeVisible();
  await page.selectOption('#model-float', 'mock');
}

async function importCoverage(page: Page) {
  await page.setInputFiles('input[type=file]', FIXTURE);
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect
    .poll(async () => page.evaluate(() => !!localStorage.getItem('bpmn-studio.richGraph.v1')))
    .toBe(true);
}

async function send(page: Page, text: string) {
  const input = page.locator('textarea[placeholder^="Describe"]');
  await input.fill(text);
  await input.press('Enter');
}

async function chatLength(page: Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('bpmn-studio.chat.v1') || '[]').length);
}

async function waitAssistant(page: Page, before: number) {
  await page.waitForFunction(
    (length) => {
      const chat = JSON.parse(localStorage.getItem('bpmn-studio.chat.v1') || '[]');
      return chat.length > length && chat[chat.length - 1]?.role === 'assistant';
    },
    before,
    { timeout: 20_000 },
  );
}

async function submit(page: Page, text: string) {
  const before = await chatLength(page);
  await send(page, text);
  await waitAssistant(page, before);
}

test('shows the privacy gate before the first prompt', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'bpmn-ai-storage',
      JSON.stringify({
        state: {
          provider: 'deepseek',
          apiKey: '',
          isConfigured: false,
          hasAcknowledgedPrivacy: false,
          propertiesPanelCollapsed: true,
          availableModels: [],
          routerBaseUrl: '',
          routerModels: [],
        },
        version: 0,
      }),
    );
    localStorage.removeItem('bpmn-studio.richGraph.v1');
    localStorage.removeItem('bpmn-studio.chat.v1');
  });
  await page.goto('/');

  await expect(page.getByRole('dialog')).toContainText('Before you start');
  await expect(page.getByText(/Prompts and diagram content are sent/i)).toBeVisible();
  await page.getByRole('button', { name: 'I understand' }).click();
  await expect(page.getByRole('dialog')).toContainText('AI Provider Configuration');

  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('bpmn-ai-storage') || '{}').state,
  );
  expect(stored.hasAcknowledgedPrivacy).toBe(true);
});

test('loads a sample diagram without an API key', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'bpmn-ai-storage',
      JSON.stringify({
        state: {
          provider: 'deepseek',
          apiKey: '',
          isConfigured: false,
          hasAcknowledgedPrivacy: false,
          propertiesPanelCollapsed: true,
          availableModels: [],
          routerBaseUrl: '',
          routerModels: [],
        },
        version: 0,
      }),
    );
    localStorage.removeItem('bpmn-studio.richGraph.v1');
    localStorage.removeItem('bpmn-studio.chat.v1');
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'I understand' }).click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('AI Provider Configuration');
  await dialog.getByRole('button', { name: 'Explore sample' }).click();

  await expect(page.locator('.djs-element').first()).toBeVisible({ timeout: 15_000 });
  await expect(dialog).toBeHidden();
  await expect(page.locator('textarea[placeholder="Configure API key in settings first"]')).toBeVisible();
});

test('auto-grows the prompt up to its max height', async ({ page }) => {
  await openApp(page);
  const input = page.locator('textarea[placeholder^="Describe"]');
  const initialHeight = (await input.boundingBox())?.height ?? 0;
  await input.fill('line one\nline two\nline three\nline four\nline five\nline six\nline seven');
  await expect
    .poll(async () => (await input.boundingBox())?.height ?? 0)
    .toBeGreaterThan(initialHeight + 20);
  const grownHeight = (await input.boundingBox())?.height ?? 0;
  expect(grownHeight).toBeLessThanOrEqual(132);
  await input.fill('one line');
  await expect
    .poll(async () => (await input.boundingBox())?.height ?? 0)
    .toBeLessThan(grownHeight - 20);
});

test('shows the stored provider, tests the connection and clears the API key', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Open settings' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('#provider')).toHaveValue('router');
  await expect(dialog.locator('#base-url')).toHaveValue(MOCK_BASE_URL);
  await expect(dialog.getByPlaceholder('Model ID (e.g. openai/gpt-4o)')).toHaveValue('mock');

  await dialog.locator('#api-key').fill('test-key');
  await dialog.getByRole('button', { name: 'Test connection' }).click();
  await expect(dialog.getByText('Connection OK')).toBeVisible();

  await dialog.getByRole('button', { name: 'Clear stored key' }).click();

  await expect(page.locator('textarea[placeholder="Configure API key in settings first"]')).toBeVisible();
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('bpmn-ai-storage') || '{}').state,
  );
  expect(stored.apiKey).toBe('');
});

test('warns when a group reference has no matching frame', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  await submit(page, 'Put the manual check in a frame without a frame.');
  await expect(page.getByText(/group Manual Step has no matching frame/)).toBeVisible();
  await expect(page.locator('.bg-red-50')).toHaveCount(0);

  const graph = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph,
  );
  expect(graph.elements.find((element: { type: string }) => element.type.endsWith('Task'))?.group).toBe(
    'Manual Step',
  );
});

test('blocks three link events sharing one link name', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  await send(page, 'Add three links named DUP.');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Apply structural change?');
  await dialog.getByRole('button', { name: 'Apply change' }).click();
  await expect(page.getByText(/link DUP needs exactly one throw and one catch/).first()).toBeVisible();

  const graph = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph,
  );
  expect(graph.elements.some((element: { id: string }) => element.id.startsWith('link_dup_'))).toBe(false);
});

test('warns when a link pair crosses pools', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', PARTICIPANT_MESSAGE_FIXTURE);
  await expect
    .poll(async () => page.evaluate(() => !!localStorage.getItem('bpmn-studio.richGraph.v1')))
    .toBe(true);

  const before = await chatLength(page);
  await send(page, 'Pair a cross-pool link.');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Apply structural change?');
  await dialog.getByRole('button', { name: 'Apply change' }).click();
  await waitAssistant(page, before);
  await expect(page.getByText(/link CROSS pairs events in different pools/)).toBeVisible();
  await expect(page.locator('.bg-red-50')).toHaveCount(0);
});

test('imports a BPMN file and renders the extended coverage fixture', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  const graph = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph,
  );
  const types = graph.elements.map((element: { type: string }) => element.type);
  expect(types).toContain('bpmn:ManualTask');
  expect(types).toContain('bpmn:InclusiveGateway');
  expect(types).toContain('bpmn:SendTask');
  expect(types).toContain('bpmn:ReceiveTask');
  expect(graph.elements.find((element: { id: string }) => element.id === 'timer').timer).toEqual({
    type: 'duration',
    value: 'PT1H',
  });
  await expect(page.locator('.bg-amber-50')).toHaveCount(0);
  await expect(page.locator('.bg-red-50')).toHaveCount(0);
});

test('imports a boundary event inside a subprocess and lays it out', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', NESTED_BOUNDARY_FIXTURE);
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect
    .poll(async () => page.evaluate(() => !!localStorage.getItem('bpmn-studio.richGraph.v1')))
    .toBe(true);

  const graph = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph,
  );
  const boundary = graph.elements.find((element: { id: string }) => element.id === 'timeout');
  expect(boundary?.type).toBe('bpmn:BoundaryEvent');
  expect(boundary?.attachedTo).toBe('check');
  expect(boundary?.subprocessId).toBeUndefined();
  expect(graph.flows.some((flow: { id: string }) => flow.id === 'rf3')).toBe(true);
  await expect(page.locator('.bg-red-50')).toHaveCount(0);
});

test('imports a transaction and lays it out', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', TRANSACTION_FIXTURE);
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect
    .poll(async () => page.evaluate(() => !!localStorage.getItem('bpmn-studio.richGraph.v1')))
    .toBe(true);

  const graph = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph,
  );
  const transaction = graph.elements.find((element: { id: string }) => element.id === 'booking');
  expect(transaction?.type).toBe('bpmn:Transaction');
  expect(transaction?.transaction?.method).toBe('##Compensate');
  expect(
    graph.elements.find((element: { id: string }) => element.id === 'reserve')?.subprocessId,
  ).toBe('booking');
  await expect(page.locator('.bg-red-50')).toHaveCount(0);
});

test('imports nested lanes and preserves their hierarchy', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', NESTED_LANES_FIXTURE);
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect
    .poll(async () => page.evaluate(() => !!localStorage.getItem('bpmn-studio.richGraph.v1')))
    .toBe(true);

  const graph = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph,
  );
  const inner = graph.lanes.find((lane: { id: string }) => lane.id === 'inner_a');
  expect(inner?.parentLaneId).toBe('outer');
  expect(inner?.order).toBe(0);
  expect(graph.elements.find((element: { id: string }) => element.id === 'review')?.laneId).toBe('inner_a');
  await expect(page.locator('.bg-red-50')).toHaveCount(0);
});

test('imports an event subprocess and lays it out', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', EVENT_SUBPROCESS_FIXTURE);
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect
    .poll(async () => page.evaluate(() => !!localStorage.getItem('bpmn-studio.richGraph.v1')))
    .toBe(true);

  const graph = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph,
  );
  const eventSubprocess = graph.elements.find((element: { id: string }) => element.id === 'on_error');
  expect(eventSubprocess?.triggeredByEvent).toBe(true);
  expect(
    graph.elements.find((element: { id: string }) => element.id === 'error_start')?.eventDefinition,
  ).toBe('error');
  await expect(page.locator('.bg-red-50')).toHaveCount(0);
});

test('imports participant message flows and lays them out', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', PARTICIPANT_MESSAGE_FIXTURE);
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect
    .poll(async () => page.evaluate(() => !!localStorage.getItem('bpmn-studio.richGraph.v1')))
    .toBe(true);

  const graph = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph,
  );
  const messages = graph.flows.filter((flow: { kind: string }) => flow.kind === 'message');
  expect(messages).toHaveLength(2);
  expect(messages.some((flow: { from: string; to: string }) => flow.from === 'pool_customer')).toBe(true);
  expect(messages.some((flow: { from: string; to: string }) => flow.to === 'pool_supplier')).toBe(true);
  await expect(page.locator('.bg-red-50')).toHaveCount(0);
});

test('answers a question without changing the graph', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);
  const before = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph.elements.map(
      (element: { id: string }) => element.id,
    ),
  );

  await submit(page, 'Explain the timer.');
  await expect(page.getByText('Answer ready')).toBeVisible();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const chat = JSON.parse(localStorage.getItem('bpmn-studio.chat.v1') || '[]');
        return chat[chat.length - 1]?.display ?? '';
      }),
    )
    .toContain('PT1H');
  const after = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph.elements.map(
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

  let graph = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph,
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
      page.evaluate(() => {
        const graph = JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph;
        return graph.lanes?.some((lane: { name: string }) => lane.name === 'Legal') ?? false;
      }),
    )
    .toBe(true);

  graph = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph,
  );
  const legal = graph.lanes.find((lane: { name: string }) => lane.name === 'Legal');
  expect(graph.elements.find((element: { name: string }) => element.name === 'Manual check')?.laneId).toBe(
    legal.id,
  );
});

test('repairs a semantically invalid edit once', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  await submit(page, "Rename 'Manual check' to 'Manual review' and break semantic.");
  const start = await page.evaluate(() => {
    const graph = JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph;
    return graph.elements.find((element: { id: string }) => element.id === 'start');
  });
  expect(start.eventDefinition).toBeUndefined();
  await expect(page.locator('.bg-red-50')).toHaveCount(0);
  await expect(page.locator('.djs-element').first()).toBeVisible();
});

test('preserves a manual shape move through an incremental apply', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  const shape = page.locator('.djs-element[data-element-id="manual"]').first();
  const before = await shape.boundingBox();
  expect(before).not.toBeNull();
  if (!before) return;

  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    before.x + before.width / 2 + 170,
    before.y + before.height / 2 + 45,
    { steps: 12 },
  );
  await page.mouse.up();
  await page.waitForTimeout(300);

  const moved = await shape.boundingBox();
  expect(moved).not.toBeNull();
  if (!moved) return;
  expect(Math.abs(moved.x - before.x)).toBeGreaterThan(20);

  await submit(page, "Add a service task named 'Notify Legal' after 'Manual check' and connect it.");
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const graph = JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph;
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

test('restores a manual canvas edit after reload', async ({ page, context }) => {
  await openApp(page);
  await importCoverage(page);

  const shape = page.locator('.djs-element[data-element-id="manual"]').first();
  const before = await shape.boundingBox();
  expect(before).not.toBeNull();
  if (!before) return;

  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2 + 130, before.y + before.height / 2 + 35, {
    steps: 10,
  });
  await page.mouse.up();
  await page.waitForTimeout(600);

  await expect
    .poll(async () =>
      page.evaluate(() => !!localStorage.getItem('bpmn-studio.canvasDraft.v1')),
    )
    .toBe(true);

  const moved = await shape.boundingBox();
  expect(moved).not.toBeNull();
  if (!moved) return;

  // A new page has no init script, so it loads the graph and manual draft from
  // storage exactly like a reload would.
  const restoredPage = await context.newPage();
  await restoredPage.goto('/');
  await expect(restoredPage.locator('.djs-element[data-element-id="manual"]').first()).toBeVisible();
  await expect
    .poll(async () => {
      const box = await restoredPage
        .locator('.djs-element[data-element-id="manual"]')
        .first()
        .boundingBox();
      return box ? Math.abs(box.x - moved.x) : 999;
    })
    .toBeLessThan(5);

  const restored = await restoredPage
    .locator('.djs-element[data-element-id="manual"]')
    .first()
    .boundingBox();
  expect(restored).not.toBeNull();
  if (!restored) return;
  expect(Math.abs(restored.y - moved.y)).toBeLessThan(5);
  await restoredPage.close();
});

test('restores the diagram before an applied AI edit', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  await send(page, "Add a service task named 'Notify Legal' after 'Manual check' and connect it.");

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const graph = JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph;
        return graph.elements.some((element: { id: string }) => element.id === 'task_notify_legal');
      }),
    )
    .toBe(true);

  await page.getByRole('button', { name: 'Restore previous diagram' }).click();
  const restoreDialog = page.getByRole('dialog');
  await expect(restoreDialog).toContainText('Restore previous diagram?');
  await restoreDialog.getByRole('button', { name: 'Restore diagram' }).click();
  await expect(restoreDialog).toBeHidden();

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const graph = JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph;
        return graph.elements.some((element: { id: string }) => element.id === 'task_notify_legal');
      }),
    )
    .toBe(false);

  // Undo the restore itself.
  await page.getByRole('button', { name: 'Redo the restore' }).click();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const graph = JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph;
        return graph.elements.some((element: { id: string }) => element.id === 'task_notify_legal');
      }),
    )
    .toBe(true);
});

test('keeps a manual canvas deletion when the assistant edits', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  const shape = page.locator('.djs-element[data-element-id="manual"]').first();
  await shape.click();
  await page.keyboard.press('Delete');
  await expect(shape).toHaveCount(0);
  await expect
    .poll(async () =>
      page.evaluate(() => !!localStorage.getItem('bpmn-studio.canvasDraft.v1')),
    )
    .toBe(true);

  await submit(page, "Add a service task named 'Notify Legal' after 'Manual check' and connect it.");
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const graph = JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph;
        return graph.elements.some((element: { id: string }) => element.id === 'manual');
      }),
    )
    .toBe(false);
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
        const graph = JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph;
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
        const graph = JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph;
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
        const graph = JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph;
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
    JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph.lanes?.map(
      (lane: { name: string }) => lane.name,
    ),
  );
  expect(lanes?.includes('Legal')).not.toBe(true);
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
  expect(apiCalls).toBe(1);
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const graph = JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph;
        return graph.elements.some((element: { name: string }) => element.name === 'Notify Legal');
      }),
    )
    .toBe(true);
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.locator('.bg-red-50')).toHaveCount(0);
});

test('applies data-store, group, loop and conditional creates incrementally', async ({
  page,
}) => {
  await openApp(page);
  await importCoverage(page);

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
    JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph,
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
    .poll(async () => page.evaluate(() => !!localStorage.getItem('bpmn-studio.richGraph.v1')))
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
        const graph = JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph;
        const flow = graph.flows.find((item: { id: string }) => item.id === 'mf_new');
        return flow ? `${flow.kind}:${flow.from}:${flow.to}` : null;
      }),
    )
    .toBe('message:supplier_receive:pool_customer');
});

test('keeps RichGraph pool ids after a manual canvas edit', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', PARTICIPANT_MESSAGE_FIXTURE);
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect
    .poll(async () => page.evaluate(() => !!localStorage.getItem('bpmn-studio.richGraph.v1')))
    .toBe(true);

  const task = page.locator('.djs-element[data-element-id="customer_task"]').first();
  await task.click();
  await page.keyboard.press('Delete');
  await expect(task).toHaveCount(0);
  await expect
    .poll(async () =>
      page.evaluate(() => !!localStorage.getItem('bpmn-studio.canvasDraft.v1')),
    )
    .toBe(true);

  await submit(page, "Add a service task named 'Notify Legal' after 'Manual check' and connect it.");
  await expect(page.getByRole('dialog')).toBeHidden();

  const graph = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph,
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

test('marks built-in model defaults when the provider list is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'bpmn-ai-storage',
      JSON.stringify({
        state: {
          provider: 'openai',
          apiKey: 'test-key',
          isConfigured: true,
          hasAcknowledgedPrivacy: true,
          propertiesPanelCollapsed: true,
          availableModels: [],
          routerBaseUrl: '',
          routerModels: [],
        },
        version: 0,
      }),
    );
    localStorage.removeItem('bpmn-studio.richGraph.v1');
    localStorage.removeItem('bpmn-studio.chat.v1');
  });
  await page.goto('/');

  await expect(page.getByText('Model list unavailable', { exact: false })).toBeVisible();
  await expect(page.locator('#model-float')).toHaveValue('');
});

test('imports the supported part of a file and reports skipped elements', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', path.resolve('e2e/fixtures/partial-unsupported.bpmn'));
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect(page.getByText(/Skipped \d+:/).first()).toBeVisible();
  await expect(page.getByText(/AdHocSubProcess/).first()).toBeVisible();

  const graph = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph,
  );
  expect(graph.elements.map((element: { id: string }) => element.id).sort()).toEqual([
    'start_partial',
    'task_partial',
  ]);
  expect(graph.flows.map((flow: { id: string }) => flow.id)).toEqual(['flow_partial_1']);
});

test('keeps local diagnostics for a failed import and copies them', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page);

  await page.setInputFiles('input[type=file]', {
    name: 'broken.bpmn',
    mimeType: 'application/xml',
    buffer: Buffer.from('<not-bpmn>'),
  });
  await expect(page.getByText('Import failed', { exact: false }).first()).toBeVisible();

  await page.getByRole('button', { name: 'Copy diagnostics' }).click();
  await expect(page.getByRole('button', { name: 'Diagnostics copied' })).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain('BPMN import failed');

  // The log survives a reload, so a tester can attach it after the failure.
  await page.reload();
  await expect(page.getByText('Import failed', { exact: false })).toHaveCount(0);
  const stored = await page.evaluate(() =>
    localStorage.getItem('bpmn-studio.diagnostics.v1'),
  );
  expect(stored).toContain('BPMN import failed');
});
