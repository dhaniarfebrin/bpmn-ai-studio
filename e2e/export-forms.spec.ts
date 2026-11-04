import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';
import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers';

// Export > "BPMN + forms (.zip)": a form made in the Forms workspace ships as a Camunda Forms file and the BPMN points at it.
// Run with `E2E_PORT=5312 MOCK_LLM_PORT=4512 E2E_SERVER=dev bunx playwright test e2e/export-forms.spec.ts --workers=1`.
async function openLeaveRequest(page: Page) {
  await openApp(page);
  await page.getByRole('button', { name: /^Leave request/ }).click();
  await expect(page.locator('.djs-element[data-element-id="lane_hr"]')).toBeVisible({ timeout: 15_000 });
}

const menuItem = (page: Page, name: string) => page.getByRole('menuitem', { name });
const openExport = (page: Page) => page.getByRole('button', { name: 'Export', exact: true }).click();

test('the zip item explains itself until there is an engine and a form, then ships both files', async ({ page }) => {
  test.setTimeout(90_000);
  await openLeaveRequest(page);

  await openExport(page);
  await expect(menuItem(page, 'BPMN + forms (.zip)')).toBeDisabled();
  await expect(menuItem(page, 'BPMN + forms (.zip)')).toHaveAttribute('title', /Pick Camunda 7 or Camunda 8/);
  await page.keyboard.press('Escape');

  await page.getByLabel('Engine', { exact: true }).selectOption('c8');
  await openExport(page);
  await expect(menuItem(page, 'BPMN + forms (.zip)')).toHaveAttribute('title', /Make a form/);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Create forms' }).click();
  await expect(page.getByTestId('review-pill')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('review-apply').click();
  await page.getByTestId('form-done').click();
  await expect(page.getByTestId('form-workspace')).toBeHidden();

  await openExport(page);
  await expect(menuItem(page, 'BPMN + forms (.zip)')).toBeEnabled();
  const download = page.waitForEvent('download');
  await menuItem(page, 'BPMN + forms (.zip)').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.zip$/);

  const entries = unzipSync(await readFile((await file.path()) as string));
  const names = Object.keys(entries);
  const formFile = names.find((n) => n.startsWith('forms/') && n.endsWith('.form'));
  const bpmnFile = names.find((n) => n.endsWith('.bpmn'));
  expect(formFile).toBeTruthy();
  expect(bpmnFile).toBeTruthy();
  const form = JSON.parse(strFromU8(entries[formFile as string])) as { id: string; type: string };
  expect(form.type).toBe('default');
  expect(strFromU8(entries[bpmnFile as string])).toContain(`zeebe:formDefinition formId="${form.id}"`);
});
