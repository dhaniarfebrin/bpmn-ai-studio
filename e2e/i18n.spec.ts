import { expect, test } from '@playwright/test';
import { MOCK_BASE_URL } from './helpers';

test.use({ locale: 'id-ID' });

test('the privacy gate is in Indonesian for an Indonesian browser', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'id');
  await expect(page.getByRole('button', { name: 'Saya mengerti' })).toBeVisible();
});

test('the prompt is in Indonesian and switches to English in Settings', async ({ page }) => {
  await page.addInitScript((baseUrl) => {
    localStorage.setItem(
      'bpmn-ai-storage',
      JSON.stringify({
        state: {
          provider: 'router',
          apiKey: 'test-key',
          isConfigured: true,
          hasAcknowledgedPrivacy: true,
          propertiesPanelCollapsed: true,
          availableModels: [],
          routerBaseUrl: baseUrl,
          routerModels: [{ id: 'mock', label: 'Mock' }],
        },
        version: 0,
      }),
    );
    if (!sessionStorage.getItem('e2e-fresh')) {
      sessionStorage.setItem('e2e-fresh', '1');
      localStorage.removeItem('bpmn-studio.richGraph.v2');
      localStorage.removeItem('bpmn-studio.chat.v1');
    }
  }, MOCK_BASE_URL);
  await page.goto('/');

  const prompt = page.locator('textarea[placeholder^="Jelaskan"]');
  await expect(prompt).toBeVisible();

  await page.getByRole('button', { name: 'Buka pengaturan' }).click();
  await page.getByRole('tab', { name: 'Umum' }).click();
  await page.getByLabel('Language / Bahasa').selectOption('en');

  await expect(page.locator('textarea[placeholder^="Describe"]')).toHaveCount(1);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});
