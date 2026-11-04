import { expect, test, type Page } from '@playwright/test';
import { importCoverage, openApp } from './helpers';

// A refresh reopens the workspace the tab was in (Forms on the same task, the requirements document).
// Run with `E2E_SERVER=dev bunx playwright test e2e/workspace-memory.spec.ts --workers=1`.

const RICH_KEY = 'bpmn-studio.richGraph.v2';

// `openApp` clears the diagram on every navigation, so put it back (a later init script runs after it) before reloading.
async function reloadKeepingDiagram(page: Page) {
  const graph = await page.evaluate((key) => localStorage.getItem(key), RICH_KEY);
  expect(graph).not.toBeNull();
  await page.addInitScript(
    ([key, value]) => {
      localStorage.setItem(key, value);
    },
    [RICH_KEY, graph as string] as const
  );
  await page.reload();
}

test('a refresh keeps Forms open on the same task, and closing it returns to the canvas', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: /^Leave request/ }).click();
  await expect(page.locator('.djs-element[data-element-id="lane_hr"]')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('forms-button').click();
  await expect(page.getByTestId('form-workspace')).toBeVisible();
  const task = await page.getByTestId('form-task-name').innerText();

  await reloadKeepingDiagram(page);
  await expect(page.getByTestId('form-workspace')).toBeVisible();
  await expect(page.getByTestId('form-task-name')).toHaveText(task);

  await page.getByTestId('form-done').click();
  await expect(page.getByTestId('form-workspace')).toBeHidden();
  await reloadKeepingDiagram(page);
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect(page.getByTestId('form-workspace')).toBeHidden();
});

test('a refresh keeps the requirements document open', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Requirements document…' }).click();
  await expect(page.getByTestId('reqdoc-workspace')).toBeVisible();

  await reloadKeepingDiagram(page);
  await expect(page.getByTestId('reqdoc-workspace')).toBeVisible();
});
