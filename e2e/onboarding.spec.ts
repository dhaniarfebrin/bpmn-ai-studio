import { expect, test } from '@playwright/test';

test('first impression: title, clean sample and labelled send button', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'bpmn-ai-storage',
      JSON.stringify({
        state: {
          provider: 'deepseek',
          apiKey: '',
          isConfigured: false,
          hasAcknowledgedPrivacy: false,
          propertiesPanelCollapsed: true,
          availableModels: [],
          routerBaseUrl: '',
          routerModels: [],
        },
        version: 0,
      }),
    );
    localStorage.removeItem('bpmn-studio.richGraph.v1');
    localStorage.removeItem('bpmn-studio.chat.v1');
  });
  await page.goto('/');
  await expect(page).toHaveTitle('BPMN AI Studio');
  await page.getByRole('button', { name: 'I understand' }).click();

  // The sample import needs the canvas; wait for the default diagram first.
  await expect(page.locator('.djs-element').first()).toBeVisible({ timeout: 15_000 });
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Explore sample' }).click();

  await expect(dialog).toBeHidden();
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect(page.getByText('Review order').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dismiss import warnings' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Send prompt' })).toHaveCount(1);
});
