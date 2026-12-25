import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { chatLength, openApp, send, submit, waitAssistant, exportAs } from './helpers';
import { storedEval } from './storage';

type Stored = {
  target?: string;
  docAttrs?: { attrs?: Record<string, string> };
  process: { ext?: { props?: Record<string, unknown> } };
  messages?: { id: string; name: string }[];
  elements: {
    id: string;
    name: string;
    description?: string;
    ref?: string;
    script?: string;
    scriptFormat?: string;
    ext?: { extensions?: { $type: string; type?: string }[]; props?: Record<string, unknown> };
  }[];
};

const storedGraph = (page: Page): Promise<Stored> =>
  storedEval(page, (store) => JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph);

// What the app logged: a fallback or a heal means the canvas and the graph disagreed.
const divergences = (page: Page): Promise<string[]> =>
  storedEval(page, (store) =>
    (JSON.parse(store['bpmn-studio.diagnostics.v1'] || '[]') as { message: string; detail?: string }[])
      .filter((entry) => /Incremental apply fallback|State divergence/.test(entry.message))
      .map((entry) => `${entry.message}: ${entry.detail ?? ''}`),
  );

const engine = (page: Page) => page.getByLabel('Engine', { exact: true });

async function exportXml(page: Page): Promise<string> {
  const download = page.waitForEvent('download');
  await exportAs(page, 'BPMN');
  return readFile((await (await download).path()) as string, 'utf8');
}

async function generate(page: Page) {
  await submit(page, 'Make a simple approval process');
  await expect.poll(async () => (await storedGraph(page).catch(() => null))?.elements?.length).toBe(3);
}

// The mock adds a service task 'Notify Legal' after the first task; it is a structural edit, so it asks first.
async function addServiceTask(page: Page) {
  const length = await chatLength(page);
  await send(page, "Add a service task named 'Notify Legal' after 'Work' and connect it.");
  await page.getByRole('dialog').getByRole('button', { name: 'Apply change' }).click();
  await waitAssistant(page, length);
  await expect.poll(async () => (await storedGraph(page)).elements.some((e) => e.name === 'Notify Legal')).toBe(true);
}

async function openPanel(page: Page) {
  await page.getByRole('button', { name: 'Show Properties Panel' }).click();
}

// Panel groups start closed: open one by its title and return its field by label.
async function field(page: Page, group: string, label: string) {
  const header = page.locator('.bio-properties-panel-group-header', { hasText: group }).first();
  const input = page.getByLabel(label, { exact: true }).first();
  if (!(await input.isVisible())) await header.click();
  return input;
}

const task = (page: Page, id: string) => page.locator(`.djs-element[data-element-id="${id}"]`).first();

test('a plain diagram shows no engine group in the panel and no placeholder summary', async ({ page }) => {
  await openApp(page);
  await generate(page);
  await expect(engine(page)).toHaveValue('none');
  await openPanel(page);
  await task(page, 'task').click();
  await expect(page.locator('.bio-properties-panel-group-header', { hasText: 'General' }).first()).toBeVisible();
  // Neither engine's groups: no implementation, no task definition, no extension properties.
  for (const title of ['Implementation', 'Task definition', 'Extension properties', 'Job execution']) {
    await expect(page.locator('.bio-properties-panel-group-header', { hasText: title })).toHaveCount(0);
  }
  await expect(page.getByTestId('placeholder-summary')).toHaveCount(0);
  expect(await exportXml(page)).not.toContain('modeler:executionPlatform');
});

test('Camunda 8: panel edit reaches the graph, survives an AI edit, and is exported', async ({ page }) => {
  await openApp(page);
  await generate(page);
  await engine(page).selectOption('c8');
  await expect.poll(async () => (await storedGraph(page)).target).toBe('c8');
  const stored = await storedGraph(page);
  expect(stored.docAttrs?.attrs).toMatchObject({
    'modeler:executionPlatform': 'Camunda Cloud',
    'modeler:executionPlatformVersion': '8.6.0',
  });
  expect(stored.process.ext?.props?.isExecutable).toBe(true);

  await addServiceTask(page);
  // The new service task got a placeholder job type, and the user is told.
  const summary = page.getByTestId('placeholder-summary');
  await expect(summary).toContainText('1 step uses a placeholder');

  await openPanel(page);
  await task(page, 'task_notify_legal').click();
  const taskType = await field(page, 'Task definition', 'Job type');
  await expect(taskType).toHaveValue('placeholder');
  await taskType.fill('send-legal-notice');
  await taskType.blur();
  await page.waitForTimeout(400);

  // Another AI edit (a rename replayed in place): the panel edit is read into the graph and kept.
  await submit(page, "Rename the step 'Work' to 'Work done'.");
  await expect.poll(async () => (await storedGraph(page)).elements.some((e) => e.name === 'Work done')).toBe(true);
  const after = await storedGraph(page);
  const notify = after.elements.find((e) => e.id === 'task_notify_legal');
  expect(notify?.ext?.extensions).toContainEqual(expect.objectContaining({ $type: 'zeebe:TaskDefinition', type: 'send-legal-notice' }));
  // Replaced by the user: no longer a placeholder.
  await expect(summary).toHaveCount(0);
  // The placeholder fill and the panel edit never made the canvas and the graph disagree.
  expect(await divergences(page)).toEqual([]);

  const xml = await exportXml(page);
  expect(xml).toContain('zeebe:taskDefinition');
  expect(xml).toContain('type="send-legal-notice"');
  expect(xml).toContain('modeler:executionPlatform="Camunda Cloud"');
  expect(xml).toContain('isExecutable="true"');
});

test('Camunda 8 to Camunda 7 is refused, and the diagram stays on Camunda 8', async ({ page }) => {
  await openApp(page);
  await generate(page);
  await engine(page).selectOption('c8');
  await expect.poll(async () => (await storedGraph(page)).target).toBe('c8');
  await engine(page).selectOption('c7');
  await expect(page.getByTestId('engine-target-blocked')).toContainText('cannot be converted');
  await expect(engine(page)).toHaveValue('c8');
  expect((await storedGraph(page)).target).toBe('c8');
});

test('Camunda back to None is allowed while the diagram has no engine settings of its own, and refused after', async ({ page }) => {
  await openApp(page);
  await generate(page);
  await engine(page).selectOption('c7');
  await expect.poll(async () => (await storedGraph(page)).target).toBe('c7');
  // Only what the app filled in: it leaves with the engine.
  await engine(page).selectOption('none');
  await expect.poll(async () => (await storedGraph(page)).target).toBeUndefined();
  expect(await exportXml(page)).not.toContain('camunda:');

  // A setting the user chose cannot be dropped silently.
  await engine(page).selectOption('c7');
  await expect.poll(async () => (await storedGraph(page)).target).toBe('c7');
  await openPanel(page);
  await task(page, 'task').click();
  const assignee = await field(page, 'Assignment', 'Assignee');
  await assignee.fill('alice');
  await assignee.blur();
  await page.waitForTimeout(400);
  await engine(page).selectOption('none');
  await expect(page.getByTestId('engine-target-blocked')).toContainText('Camunda 7 settings');
  await expect(engine(page)).toHaveValue('c7');
  expect(await exportXml(page)).toContain('camunda:assignee="alice"');
});

for (const [value, label, platform, marker] of [
  ['c7', 'Camunda 7', 'Camunda Platform', 'camunda:expression="${true}"'],
  ['c8', 'Camunda 8', 'Camunda Cloud', 'zeebe:taskDefinition type="placeholder"'],
] as const) {
  test(`${label}: a generated diagram exports deployable, with the placeholders listed`, async ({ page }) => {
    await openApp(page);
    await generate(page);
    await addServiceTask(page);
    await engine(page).selectOption(value);
    await expect.poll(async () => (await storedGraph(page)).target).toBe(value);

    const summary = page.getByTestId('placeholder-summary');
    await expect(summary).toContainText('1 step uses a placeholder so the diagram can be deployed');
    await summary.getByRole('button', { name: 'Show which' }).click();
    await expect(page.getByTestId('placeholder-list')).toContainText('Notify Legal');

    expect(await divergences(page)).toEqual([]);
    const xml = await exportXml(page);
    expect(xml).toContain('isExecutable="true"');
    expect(xml).toContain(marker);
    expect(xml).toContain(`modeler:executionPlatform="${platform}"`);
    // No dialog stood in the way of the export.
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
}

test('the engine can be picked before any diagram exists, and the first diagram takes it', async ({ page }) => {
  await openApp(page);
  await engine(page).selectOption('c8');
  await expect(engine(page)).toHaveValue('c8');
  await generate(page);
  await expect.poll(async () => (await storedGraph(page)).target).toBe('c8');
  await expect(engine(page)).toHaveValue('c8');
});

test('changing the process id in the panel is allowed, with a warning', async ({ page }) => {
  await openApp(page);
  await generate(page);
  await engine(page).selectOption('c7');
  await expect.poll(async () => (await storedGraph(page)).target).toBe('c7');
  await openPanel(page);
  // Empty canvas selects the process itself. The canvas is full-bleed, so aim between the cards, above the diagram.
  await page.locator('.djs-container').click({ position: { x: 700, y: 150 } });
  const id = await field(page, 'General', 'ID');
  await id.fill('Process_renamed');
  await id.blur();
  await expect(page.getByText('key the engine deploys this process under')).toBeVisible();
});

test('a step changed by hand gets its placeholder before the export, and is listed', async ({ page }) => {
  await openApp(page);
  await generate(page);
  await engine(page).selectOption('c7');
  await expect.poll(async () => (await storedGraph(page)).target).toBe('c7');
  await expect(page.getByTestId('placeholder-summary')).toHaveCount(0);

  // Turn the user task into a service task on the canvas: an edit only the canvas knows about.
  await task(page, 'task').click();
  await page.locator('.djs-context-pad .bpmn-icon-screw-wrench').click();
  await page.locator('.djs-popup .bpmn-icon-service').click();
  await expect(page.locator('.djs-popup')).toHaveCount(0);

  const xml = await exportXml(page);
  expect(xml).toContain('serviceTask');
  expect(xml).toContain('camunda:expression="${true}"');
  await expect(page.getByTestId('placeholder-summary')).toContainText('1 step uses a placeholder');
  expect(await divergences(page)).toEqual([]);
});

// The placeholders of the standard fields (a message and its reference, a script body and its language)
// are fields of the graph the model reads: they stay through an AI edit and leave with the engine.
test('Camunda 7: placeholder message and script are first-class, survive an AI edit, and leave with the engine', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', path.resolve('e2e/fixtures/placeholder-c7.bpmn'));
  await expect(task(page, 'catch_payment')).toBeVisible();
  await expect(engine(page)).toHaveValue('c7');
  await expect.poll(async () => (await storedGraph(page).catch(() => null))?.messages?.length).toBe(2);

  const byId = (graph: Stored, id: string) => graph.elements.find((element) => element.id === id);
  const filled = await storedGraph(page);
  const payment = filled.messages?.find((message) => message.name === 'Payment Received');
  expect(payment).toBeDefined();
  expect(byId(filled, 'catch_payment')?.ref).toBe(payment?.id);
  expect(byId(filled, 'task_calc')).toMatchObject({ script: '${true}', scriptFormat: 'juel' });
  // The model-visible fields hold them, not the engine data slot.
  expect(byId(filled, 'task_calc')?.ext?.props).toBeUndefined();
  await expect(page.getByTestId('placeholder-summary')).toContainText('2 steps use a placeholder');

  // An AI edit in place keeps the placeholders and does not make the canvas and the graph disagree.
  await submit(page, 'Document the review step.');
  await expect
    .poll(async () => byId(await storedGraph(page), 'task_review')?.description)
    .toBe('Reviewed by two people.');
  const after = await storedGraph(page);
  expect(after.messages).toEqual(filled.messages);
  expect(byId(after, 'catch_payment')?.ref).toBe(payment?.id);
  expect(byId(after, 'task_calc')).toMatchObject({ script: '${true}', scriptFormat: 'juel' });
  await expect(page.getByTestId('placeholder-summary')).toContainText('2 steps use a placeholder');
  expect(await divergences(page)).toEqual([]);

  const xml = await exportXml(page);
  expect(xml).toContain('name="Payment Received"');
  expect(xml).toContain('scriptFormat="juel"');
  expect(xml).toContain('<bpmn:script>${true}</bpmn:script>');

  // Back to plain BPMN: what the app filled in leaves, what the file had stays.
  await engine(page).selectOption('none');
  await expect.poll(async () => (await storedGraph(page)).target).toBeUndefined();
  const plain = await storedGraph(page);
  expect(plain.messages).toEqual([{ id: 'Message_1', name: 'Request' }]);
  expect(byId(plain, 'catch_payment')?.ref).toBeUndefined();
  expect(byId(plain, 'task_calc')?.script).toBeUndefined();
  expect(byId(plain, 'start_fields')?.ref).toBe('Message_1');
});
