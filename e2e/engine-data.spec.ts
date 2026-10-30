import path from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { chatLength, openApp, send, submit, waitAssistant } from './helpers';

// A real Camunda 7 diagram: engine data on the process, a service task and the definitions.
const C7 = path.resolve('src/lib/fixtures/camunda/c7/loan-approval-delegate.bpmn');
// The same diagram with an <import>, which the app reads but cannot write back.
const C7_NOT_KEPT = path.resolve('e2e/fixtures/camunda/camunda-7-import-not-kept.bpmn');

type Stored = {
  target?: string;
  docAttrs?: unknown;
  definitions?: unknown;
  process: { ext?: unknown };
  elements: { id: string; name: string; ext?: unknown }[];
};

async function storedGraph(page: Page): Promise<Stored> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph);
}

async function importFile(page: Page, file: string) {
  await page.setInputFiles('input[type=file]', file);
  await expect(page.locator('.djs-element[data-element-id="ServiceTask_1"]').first()).toBeVisible();
  await expect.poll(async () => (await storedGraph(page).catch(() => null))?.target).toBe('c7');
}

// What the app logged: a fallback or a heal means the canvas and the graph disagreed.
async function divergences(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    (JSON.parse(localStorage.getItem('bpmn-studio.diagnostics.v1') || '[]') as { message: string; detail?: string }[])
      .filter((entry) => /Incremental apply fallback|State divergence/.test(entry.message))
      .map((entry) => `${entry.message}: ${entry.detail ?? ''}`),
  );
}

async function exportXml(page: Page): Promise<string> {
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export BPMN' }).click();
  return readFile((await (await download).path()) as string, 'utf8');
}

test('engine data stays identical through an AI edit, a manual move, another AI edit and an export', async ({
  page,
  browser,
}) => {
  await openApp(page);
  await importFile(page, C7);
  const imported = await storedGraph(page);
  const task = imported.elements.find((element) => element.id === 'ServiceTask_1');
  expect(task?.ext).toBeTruthy();
  expect(imported.process.ext).toBeTruthy();

  // AI edit that adds a step: a structural change, so it asks first, and the diagram is laid out afresh.
  const length = await chatLength(page);
  await send(page, "Add a service task named 'Notify Legal' after 'Calculate Interest' and connect it.");
  await page.getByRole('dialog').getByRole('button', { name: 'Apply change' }).click();
  await waitAssistant(page, length);
  await expect.poll(async () => (await storedGraph(page)).elements.some((e) => e.name === 'Notify Legal')).toBe(true);

  // A manual move.
  const shape = page.locator('.djs-element[data-element-id="ServiceTask_1"]').first();
  const before = await shape.boundingBox();
  expect(before).not.toBeNull();
  if (!before) return;
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2 + 40, before.y + before.height / 2 + 60, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const moved = await shape.boundingBox();
  expect(moved && Math.abs(moved.y - before.y)).toBeGreaterThan(20);

  // Another AI edit, a rename replayed in place: the move survives and the engine data is still the file's.
  await submit(page, "Rename the step 'Calculate Interest' to 'Compute Interest'.");
  await expect.poll(async () => (await storedGraph(page)).elements.some((e) => e.name === 'Compute Interest')).toBe(true);
  const after = await shape.boundingBox();
  expect(after && moved && Math.abs(after.y - moved.y)).toBeLessThan(5);

  const stored = await storedGraph(page);
  const storedTask = stored.elements.find((element) => element.id === 'ServiceTask_1');
  expect(storedTask?.ext).toEqual(task?.ext);
  expect(stored.process.ext).toEqual(imported.process.ext);
  expect(stored.docAttrs).toEqual(imported.docAttrs);
  expect(stored.definitions).toEqual(imported.definitions);
  expect(stored.target).toBe('c7');
  // The canvas never disagreed with the graph, so no edit had to fall back or heal.
  expect(await divergences(page)).toEqual([]);

  // Export, then read the file back in a fresh session: the same engine data.
  const xml = await exportXml(page);
  expect(xml).toContain('camunda:delegateExpression="${calculateInterestService}"');
  expect(xml).toContain('camunda:historyTimeToLive="P180D"');
  expect(xml).toContain('id="loanApproval"');
  expect(xml).toContain('Compute Interest');

  const exported = test.info().outputPath('exported.bpmn');
  await writeFile(exported, xml);
  const second = await (await browser.newContext()).newPage();
  await openApp(second);
  await importFile(second, exported);
  const reread = await storedGraph(second);
  expect(reread.elements.find((element) => element.id === 'ServiceTask_1')?.ext).toEqual(task?.ext);
  expect(reread.process.ext).toEqual(imported.process.ext);
  expect(reread.docAttrs).toEqual(imported.docAttrs);
  expect(reread.definitions).toEqual(imported.definitions);
  expect(reread.target).toBe('c7');
  await second.context().close();
});

test('settings the app could not keep are shown, and asked about once before an export', async ({ page }) => {
  await openApp(page);
  await importFile(page, C7_NOT_KEPT);

  const banner = page.getByTestId('engine-lossy-warning');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('Some Camunda 7 engine settings could not be kept');
  await expect(banner).toContainText('imports is not preserved');

  // Not dismissed: the export asks first, and cancelling downloads nothing.
  await page.getByRole('button', { name: 'Export BPMN' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Export with missing settings?');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(banner).toBeVisible();

  // Export anyway: the file downloads, and the same loss is not announced again.
  await page.getByRole('button', { name: 'Export BPMN' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('dialog').getByRole('button', { name: 'Export anyway' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.bpmn$/);
  await expect(banner).toBeHidden();

  const again = await exportXml(page);
  expect(again).toContain('camunda:delegateExpression');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('dismissing the warning is enough: the export does not ask', async ({ page }) => {
  await openApp(page);
  await importFile(page, C7_NOT_KEPT);
  await expect(page.getByTestId('engine-lossy-warning')).toBeVisible();
  await page.getByRole('button', { name: 'Dismiss import warnings' }).click();
  await expect(page.getByTestId('engine-lossy-warning')).toBeHidden();
  await exportXml(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a plain BPMN diagram never asks before an export', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', path.resolve('e2e/fixtures/coverage-valid.bpmn'));
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await exportXml(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

const COVERAGE = path.resolve('e2e/fixtures/coverage-valid.bpmn');
const restoreButton = (page: Page) => page.getByRole('button', { name: /^Undo last AI change/ });

test('restore and redo switch the canvas to the target of the diagram they bring back', async ({ page }) => {
  await openApp(page);
  await importFile(page, C7);
  const imported = await storedGraph(page);

  // A plain diagram replaces it; the Camunda one is the restore point.
  await page.setInputFiles('input[type=file]', COVERAGE);
  await expect.poll(async () => (await storedGraph(page)).target).toBeUndefined();
  await expect(page.locator('.djs-element[data-element-id="manual"]').first()).toBeVisible();

  await restoreButton(page).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Restore diagram' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.djs-element[data-element-id="ServiceTask_1"]').first()).toBeVisible();
  expect((await storedGraph(page)).target).toBe('c7');
  expect(await exportXml(page)).toContain('camunda:delegateExpression="${calculateInterestService}"');

  // Redo goes back to the plain one, and the engine data of the Camunda one is not touched.
  await page.getByRole('button', { name: 'Redo AI change' }).click();
  await expect(page.locator('.djs-element[data-element-id="manual"]').first()).toBeVisible();
  expect((await storedGraph(page)).target).toBeUndefined();
  expect(await exportXml(page)).not.toContain('camunda:');

  // The two states swap, so a second redo is the Camunda diagram again.
  await page.getByRole('button', { name: 'Redo AI change' }).click();
  await expect(page.locator('.djs-element[data-element-id="ServiceTask_1"]').first()).toBeVisible();
  const again = await storedGraph(page);
  expect(again.elements.find((element) => element.id === 'ServiceTask_1')?.ext).toEqual(
    imported.elements.find((element) => element.id === 'ServiceTask_1')?.ext,
  );
  await expect(page.locator('.bg-red-50')).toHaveCount(0);
});

test('redo brings back an edit made on the canvas that was never synced', async ({ page }) => {
  await openApp(page);
  await importFile(page, C7);
  await page.setInputFiles('input[type=file]', COVERAGE);
  await expect(page.locator('.djs-element[data-element-id="manual"]').first()).toBeVisible();

  // Move a shape by hand: it exists only on the canvas.
  const shape = page.locator('.djs-element[data-element-id="manual"]').first();
  const before = await shape.boundingBox();
  expect(before).not.toBeNull();
  if (!before) return;
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2 + 90, before.y + before.height / 2 + 70, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const moved = await shape.boundingBox();
  expect(moved && Math.abs(moved.y - before.y)).toBeGreaterThan(20);

  await restoreButton(page).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Restore diagram' }).click();
  await expect(page.locator('.djs-element[data-element-id="ServiceTask_1"]').first()).toBeVisible();

  await page.getByRole('button', { name: 'Redo AI change' }).click();
  await expect(shape).toBeVisible();
  const back = await shape.boundingBox();
  expect(back && moved && Math.abs(back.y - moved.y)).toBeLessThan(5);
  expect(back && moved && Math.abs(back.x - moved.x)).toBeLessThan(5);
});

test('reset after a Camunda diagram leaves a canvas that takes a plain one', async ({ page }) => {
  await openApp(page);
  await importFile(page, C7);

  await page.getByTitle('Reset Diagram').dispatchEvent('click');
  await page.getByRole('dialog').getByRole('button', { name: 'Reset Diagram' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(async () => page.evaluate(() => localStorage.getItem('bpmn-studio.richGraph.v1'))).toBeNull();

  await page.setInputFiles('input[type=file]', COVERAGE);
  await expect(page.locator('.djs-element[data-element-id="manual"]').first()).toBeVisible();
  await expect(page.locator('.bg-red-50')).toHaveCount(0);
  expect(await exportXml(page)).not.toContain('camunda:');
});
