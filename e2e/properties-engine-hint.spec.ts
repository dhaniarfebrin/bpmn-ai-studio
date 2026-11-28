import { expect, test, type Page } from '@playwright/test';
import { openApp, submit } from './helpers';
import { storedEval } from './storage';

// The engine hint under the Properties tab: shown while the diagram has no engine, gone once one is set.

const storedTarget = (page: Page): Promise<string | undefined> =>
  storedEval(page, (store) => JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null')?.graph?.target);

async function generate(page: Page) {
  await submit(page, 'Make a simple approval process');
  await expect.poll(async () => storedEval(page, (store) => JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null')?.graph?.elements?.length)).toBe(3);
}

const hint = (page: Page) => page.getByTestId('engine-hint');
const group = (page: Page, title: string) => page.locator('.bio-properties-panel-group-header', { hasText: title }).first();

test('no diagram: no hint', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Show Properties Panel' }).click();
  await expect(hint(page)).toHaveCount(0);
});

test('None: the hint offers both engines, and Camunda 8 brings its settings into the panel', async ({ page }) => {
  await openApp(page);
  await generate(page);
  await page.getByRole('button', { name: 'Show Properties Panel' }).click();
  await expect(hint(page)).toBeVisible();
  await expect(hint(page).getByRole('button', { name: 'Camunda 7' })).toBeEnabled();
  await page.locator('.djs-element[data-element-id="task"]').first().click();
  await expect(group(page, 'General')).toBeVisible();
  await expect(group(page, 'Implementation')).toHaveCount(0);

  await hint(page).getByRole('button', { name: 'Camunda 8' }).click();
  await expect.poll(() => storedTarget(page)).toBe('c8');
  await expect(page.getByLabel('Engine', { exact: true })).toHaveValue('c8');
  await expect(hint(page)).toHaveCount(0);
  // The target switch builds a new modeler, so pick the step again. A Camunda 8 step has a group that plain BPMN lacks.
  await page.locator('.djs-element[data-element-id="task"]').first().click();
  await expect(group(page, 'General')).toBeVisible();
  await expect(group(page, 'Implementation')).toBeVisible();
});

test('the hint is only on the Properties tab', async ({ page }) => {
  await openApp(page);
  await generate(page);
  await page.getByRole('button', { name: 'Show Properties Panel' }).click();
  await expect(hint(page)).toBeVisible();
  await page.getByRole('tab', { name: 'Form' }).click();
  await expect(hint(page)).toHaveCount(0);
  await page.getByRole('tab', { name: 'Properties' }).click();
  await expect(hint(page)).toBeVisible();
});
