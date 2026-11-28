import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { exportAs, openApp } from './helpers';
import { storedEval } from './storage';

// Engine checks (Camunda 7 and 8) over the live canvas: the issues card lists them, "Show" goes to the field,
// the panel marks the field, and fixing it clears the check. Nothing blocks an export.
const C8 = path.resolve('e2e/fixtures/engine-lint-c8.bpmn');
const C7 = path.resolve('e2e/fixtures/engine-lint-c7.bpmn');

async function load(page: Page, file: string, target: 'c7' | 'c8') {
  await openApp(page);
  await page.setInputFiles('input[type=file]', file);
  await expect
    .poll(() => storedEval(page, (store) => JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null')?.graph?.target))
    .toBe(target);
}

const section = (page: Page) => page.getByTestId('engine-issues');
const items = (page: Page) => page.getByTestId('engine-issue');
const step = (page: Page, id: string) => page.locator(`.djs-element[data-element-id="${id}"]`).first();

test('Camunda 8: checks are listed, Show focuses the field, fixing it clears the check, export stays open', async ({ page }) => {
  await load(page, C8, 'c8');
  await expect(section(page)).toBeVisible();
  await expect(items(page)).toHaveCount(2);
  // An error reads as a problem; both name their step.
  await expect(items(page).filter({ hasText: 'Run subprocess' })).toHaveAttribute('data-severity', 'error');
  await expect(items(page).filter({ hasText: 'Post update' })).toContainText('not valid FEEL');
  await expect(section(page)).toContainText('never stop an export');
  // The popover header counts the same items as the section it holds.
  await expect(section(page)).toContainText('Engine checks (2)');
  await expect(page.getByTestId('issues-banner')).toContainText('Issues (2)');

  // Show: the step is selected, the card opens on its panel and the field of the check has focus.
  await items(page).filter({ hasText: 'Run subprocess' }).getByRole('button', { name: 'Show' }).click();
  await expect(page.getByTestId('properties-panel')).toBeVisible();
  const processId = page.locator('.bio-properties-panel-entry[data-entry-id="targetProcessId"] input, .bio-properties-panel-entry[data-entry-id="targetProcessId"] [contenteditable]').first();
  await expect(processId).toBeFocused();
  // The panel marks the field with the same check.
  await expect(page.locator('.bio-properties-panel-entry[data-entry-id="targetProcessId"].has-error')).toBeVisible();

  await page.keyboard.type('child-process');
  await page.keyboard.press('Tab');
  await expect(items(page)).toHaveCount(1, { timeout: 5_000 });
  await expect(items(page).first()).toContainText('Post update');
  await expect(section(page)).toContainText('Engine checks (1)');
  await expect(page.getByTestId('issues-banner')).toContainText('Issues (1)');

  await expect(page.locator('.bio-properties-panel-entry[data-entry-id="targetProcessId"].has-error')).toHaveCount(0);

  // The other check (an invalid FEEL job type): Show with the card already open lands in the FEEL editor.
  await items(page).first().getByRole('button', { name: 'Show' }).click();
  await expect(page.locator('.bio-properties-panel-entry[data-entry-id="taskDefinitionType"] .cm-content')).toBeFocused();
  await expect(page.locator('.bio-properties-panel-entry[data-entry-id="taskDefinitionType"].has-error')).toBeVisible();
  // Another step's check is not shown on this step's panel.
  await step(page, 'Start').click();
  await expect(page.locator('.bio-properties-panel-entry.has-error')).toHaveCount(0);

  // Export is never blocked by the checks.
  const download = page.waitForEvent('download');
  await exportAs(page, 'BPMN');
  expect((await download).suggestedFilename()).toMatch(/\.bpmn$/);
});

test('Camunda 7: our own rule (call activity without a called element) is listed and clears when fixed', async ({ page }) => {
  await load(page, C7, 'c7');
  await expect(items(page)).toHaveCount(1);
  await expect(items(page).first()).toContainText('does not say which process it calls');

  await items(page).first().getByRole('button', { name: 'Show' }).click();
  await expect(page.getByTestId('properties-panel')).toBeVisible();
  await expect(page.locator('.bio-properties-panel-entry[data-entry-id="calledElementType"].has-error')).toBeVisible();
  // Choosing the kind of call makes the field appear, and the check now points at it.
  await page.locator('.bio-properties-panel-entry[data-entry-id="calledElementType"] select').selectOption('bpmn');
  const calledElement = page.locator('.bio-properties-panel-entry[data-entry-id="calledElement"] input');
  await expect(calledElement).toBeVisible();
  await calledElement.fill('child-process');
  await calledElement.blur();
  await expect(section(page)).toHaveCount(0, { timeout: 5_000 });
});

test('the check text follows the language', async ({ page }) => {
  await load(page, C7, 'c7');
  await expect(items(page).first()).toContainText('does not say which process it calls');
  await page.getByRole('button', { name: 'Open settings' }).click();
  await page.getByRole('tab', { name: 'General' }).click();
  await page.getByLabel('Language / Bahasa').selectOption('id');
  await page.keyboard.press('Escape');
  await expect(items(page).first()).toContainText('belum menyebut proses yang dipanggil');
});
