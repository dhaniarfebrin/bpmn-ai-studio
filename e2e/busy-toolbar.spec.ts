import { expect, test } from '@playwright/test';
import { importCoverage, openApp, send } from './helpers';

test('import and reset are locked while the assistant works, free again after cancel', async ({
  page,
}) => {
  await openApp(page);
  await importCoverage(page);
  const importButton = page.getByRole('button', { name: 'Import BPMN' });
  // Reset sits in the diagram menu: open it, read the row, close it again.
  const resetState = async () => {
    await page.getByRole('button', { name: 'Open diagrams' }).click();
    const reset = page.getByRole('dialog').getByRole('button', { name: 'Reset Diagram' });
    const state = { enabled: await reset.isEnabled(), title: await reset.getAttribute('title') };
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    return state;
  };
  const tidyButton = page.getByRole('button', { name: 'Tidy layout' });
  await expect(importButton).toBeEnabled();
  expect((await resetState()).enabled).toBe(true);
  await expect(tidyButton).toBeEnabled();

  await send(page, 'mock-slow');
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible();
  await expect(importButton).toBeDisabled();
  await expect(tidyButton).toBeDisabled();
  expect(await resetState()).toEqual({
    enabled: false,
    title: 'Wait for the assistant to finish, or cancel it first',
  });

  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(importButton).toBeEnabled({ timeout: 2_000 });
  await expect(tidyButton).toBeEnabled();
  expect(await resetState()).toEqual({ enabled: true, title: 'Reset Diagram' });
});
