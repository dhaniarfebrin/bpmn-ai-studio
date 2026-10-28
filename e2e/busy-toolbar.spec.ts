import { expect, test } from '@playwright/test';
import { importCoverage, openApp, send } from './helpers';

test('import and reset are locked while the assistant works, free again after cancel', async ({
  page,
}) => {
  await openApp(page);
  await importCoverage(page);
  const importButton = page.getByRole('button', { name: 'Import BPMN' });
  const resetButton = page.getByRole('button', { name: 'Reset Diagram' });
  const tidyButton = page.getByRole('button', { name: 'Tidy layout' });
  await expect(importButton).toBeEnabled();
  await expect(resetButton).toBeEnabled();
  await expect(tidyButton).toBeEnabled();

  await send(page, 'mock-slow');
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible();
  await expect(importButton).toBeDisabled();
  await expect(resetButton).toBeDisabled();
  await expect(tidyButton).toBeDisabled();
  await expect(resetButton).toHaveAttribute(
    'title',
    'Wait for the assistant to finish, or cancel it first',
  );

  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(importButton).toBeEnabled({ timeout: 2_000 });
  await expect(resetButton).toBeEnabled();
  await expect(tidyButton).toBeEnabled();
  await expect(resetButton).toHaveAttribute('title', 'Reset Diagram');
});
