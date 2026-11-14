import { expect, test } from '@playwright/test';

// This project's build has an empty VITE_API_URL (see playwright.cloud.config.ts): nothing cloud-related renders.
test('without VITE_API_URL the cloud UI is absent', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.addInitScript(() => {
    localStorage.setItem('bpmn-studio.debug.motion', 'off');
    localStorage.setItem(
      'bpmn-ai-storage',
      JSON.stringify({ state: { provider: 'router', apiKey: 'k', isConfigured: true, hasAcknowledgedPrivacy: true, routerBaseUrl: 'http://127.0.0.1:1/v1', routerModels: [{ id: 'mock', label: 'Mock' }] }, version: 0 }),
    );
  });
  await page.goto('/');
  await expect(page.getByTestId('cloud-sign-in')).toHaveCount(0);
  await expect(page.getByTestId('cloud-status')).toHaveCount(0);
  await expect(page.getByTestId('cloud-share')).toHaveCount(0);
  await expect(page.locator('textarea[placeholder^="Describe"]')).toBeVisible(); // the app did render
  expect(requests.filter((u) => /firebase|googleapis|127\.0\.0\.1:8788/.test(u))).toEqual([]);
});
