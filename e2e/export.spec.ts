import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { importCoverage, openApp } from './helpers';

test('PNG export downloads a real PNG', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export PNG' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.png$/);

  const bytes = await readFile((await download.path()) as string);
  expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
});

test('a downloaded backup restores as an imported diagram', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  await page.getByRole('button', { name: 'Open diagrams' }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download backup' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^bpmn-ai-studio-backup-\d{4}-\d{2}-\d{2}\.json$/);

  await page.getByLabel('Backup file').setInputFiles((await download.path()) as string);
  await expect(page.getByText('Imported 1 diagrams')).toBeVisible();
  await expect(page.getByText('Untitled diagram (imported)')).toBeVisible();
});
