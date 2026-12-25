import path from 'node:path';
import { test, expect } from '@playwright/test';
import {
  EVENT_SUBPROCESS_FIXTURE,
  NESTED_BOUNDARY_FIXTURE,
  NESTED_LANES_FIXTURE,
  PARTICIPANT_MESSAGE_FIXTURE,
  TRANSACTION_FIXTURE,
  importCoverage,
  openApp,
} from './helpers';
import { storedEval } from './storage';

test('imports a BPMN file and renders the extended coverage fixture', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  const graph = await storedEval(page, (store) =>
    JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph,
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
    .poll(async () => storedEval(page, (store) => !!store['bpmn-studio.richGraph.v2']))
    .toBe(true);

  const graph = await storedEval(page, (store) =>
    JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph,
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
    .poll(async () => storedEval(page, (store) => !!store['bpmn-studio.richGraph.v2']))
    .toBe(true);

  const graph = await storedEval(page, (store) =>
    JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph,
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
    .poll(async () => storedEval(page, (store) => !!store['bpmn-studio.richGraph.v2']))
    .toBe(true);

  const graph = await storedEval(page, (store) =>
    JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph,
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
    .poll(async () => storedEval(page, (store) => !!store['bpmn-studio.richGraph.v2']))
    .toBe(true);

  const graph = await storedEval(page, (store) =>
    JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph,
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
    .poll(async () => storedEval(page, (store) => !!store['bpmn-studio.richGraph.v2']))
    .toBe(true);

  const graph = await storedEval(page, (store) =>
    JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph,
  );
  const messages = graph.flows.filter((flow: { kind: string }) => flow.kind === 'message');
  expect(messages).toHaveLength(2);
  expect(messages.some((flow: { from: string; to: string }) => flow.from === 'pool_customer')).toBe(true);
  expect(messages.some((flow: { from: string; to: string }) => flow.to === 'pool_supplier')).toBe(true);
  await expect(page.locator('.bg-red-50')).toHaveCount(0);
});

test('imports pools the layout library would reorder and keeps the declared order without a warning', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', path.resolve('src/lib/fixtures/participant-order-swapped.bpmn'));
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect
    .poll(async () => storedEval(page, (store) => !!store['bpmn-studio.richGraph.v2']))
    .toBe(true);

  const first = await page.locator('[data-element-id="P1"] .djs-visual rect').first().boundingBox();
  const second = await page.locator('[data-element-id="P2"] .djs-visual rect').first().boundingBox();
  expect(first && second && first.y < second.y).toBe(true);
  await expect(page.locator('.bg-amber-50')).toHaveCount(0);
  await expect(page.locator('.bg-red-50')).toHaveCount(0);
});

test('imports the supported part of a file and reports skipped elements', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', path.resolve('e2e/fixtures/partial-unsupported.bpmn'));
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect(page.getByText(/Skipped \d+:/).first()).toBeVisible();
  await expect(page.getByText(/Choreography task "Unsupported choreography"/).first()).toBeVisible();
  await expect
    .poll(async () => storedEval(page, (store) => !!store['bpmn-studio.richGraph.v2']))
    .toBe(true);

  const graph = await storedEval(page, (store) =>
    JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph,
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
  const stored = await storedEval(page, (store) =>
    (store['bpmn-studio.diagnostics.v1'] ?? null),
  );
  expect(stored).toContain('BPMN import failed');
});

test('imports a Camunda 8 file, then a Camunda 7 file, switching the canvas to each target', async ({
  page,
}) => {
  await openApp(page);
  const graphOf = () =>
    storedEval(page, (store) => JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null')?.graph);

  await page.setInputFiles('input[type=file]', path.resolve('src/lib/fixtures/camunda/c8/simple.bpmn'));
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect.poll(async () => (await graphOf())?.target).toBe('c8');
  const c8Shapes = await page.locator('.djs-element').count();
  expect(c8Shapes).toBeGreaterThan(0);

  await page.setInputFiles('input[type=file]', path.resolve('src/lib/fixtures/camunda/c7/order-handling.bpmn'));
  await expect.poll(async () => (await graphOf())?.target).toBe('c7');
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect(page.locator('.bg-red-50')).toHaveCount(0);
});
