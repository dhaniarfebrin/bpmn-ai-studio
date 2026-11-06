import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

// One .bpmn carries the process and its decisions: Export BPMN writes them into the file, importing it into a fresh
// diagram brings them back.
// Run with `E2E_SERVER=dev bunx playwright test e2e/dmn-bpmn-roundtrip.spec.ts --workers=1`.

const BPMN = path.resolve('src/lib/fixtures/camunda/c7/order-handling.bpmn');

test('Export BPMN carries the decisions and importing the file restores them', async ({ page, browser }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', BPMN);
  await page.getByTestId('decisions-button').click();
  await page.getByTestId('dmn-empty-new').click();
  await expect(page.locator('td.output-cell').first()).toBeVisible();
  await page.getByTestId('dmn-back').click();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Export BPMN' }).click();
  const file = await download;
  const xml = await readFile((await file.path()) as string, 'utf8');
  expect(xml).toContain('<studio:decisions');

  const other = await (await browser.newContext()).newPage();
  await openApp(other);
  await other.setInputFiles('input[type=file]', { name: file.suggestedFilename(), mimeType: 'application/xml', buffer: Buffer.from(xml) });
  await expect(other.getByTestId('decisions-count')).toHaveText('1');
  await other.getByTestId('decisions-button').click();
  await expect(other.locator('td.output-cell').first()).toBeVisible();
  await other.context().close();
});
