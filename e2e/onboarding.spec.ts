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
    if (!sessionStorage.getItem('e2e-fresh')) {
      sessionStorage.setItem('e2e-fresh', '1');
      localStorage.removeItem('bpmn-studio.richGraph.v2');
      localStorage.removeItem('bpmn-studio.chat.v1');
    }
  });
  await page.goto('/');
  await expect(page).toHaveTitle('BPMN AI Studio');
  await page.getByRole('button', { name: 'I understand' }).click();

  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Try a sample first' }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByText('Review order').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dismiss import warnings' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Send prompt' })).toHaveCount(1);
});
