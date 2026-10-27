import { expect, test } from '@playwright/test';
import { openApp, submit } from './helpers';

test('warns the other tab when one tab changes the diagram, and reload recovers', async ({ context, page }) => {
  await openApp(page);
  const other = await context.newPage();
  await other.goto('/');
  await expect(other.locator('textarea[placeholder^="Describe"]')).toBeVisible();
  await expect(other.getByRole('dialog')).toHaveCount(0);

  await submit(page, 'Create a simple approval process.');

  const dialog = other.getByRole('dialog');
  await expect(dialog).toContainText('This diagram changed in another tab');
  await expect(dialog).toContainText('Reload this tab to continue without overwriting that work.');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await other.keyboard.press('Escape');
  await expect(dialog).toBeVisible();

  await dialog.getByRole('button', { name: 'Reload' }).click();
  await expect(other.locator('.djs-element').first()).toBeVisible();
  await expect(other.getByRole('dialog')).toHaveCount(0);
});
