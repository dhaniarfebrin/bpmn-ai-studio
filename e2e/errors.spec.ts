import { expect, test } from '@playwright/test';
import { MOCK_BASE_URL, importCoverage, openApp, send } from './helpers';

const promptBox = 'textarea[placeholder^="Describe"]';
const storedGraph = (page: import('@playwright/test').Page) =>
  page.evaluate(() => localStorage.getItem('bpmn-studio.richGraph.v1'));

test('a 401 shows the key message with the provider name', async ({ page }) => {
  await openApp(page);
  await send(page, 'mock-error-401');
  await expect(page.getByText('Custom Router rejected the API key. Check it in Settings.')).toBeVisible();
});

test('a 402 shows the balance message', async ({ page }) => {
  await openApp(page);
  await send(page, 'mock-error-402');
  await expect(
    page.getByText('Custom Router reports an insufficient balance. Top up your account, then retry.'),
  ).toBeVisible();
});

test('cancelling a slow request frees the prompt and changes nothing', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);
  const before = await storedGraph(page);
  await send(page, 'mock-slow');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator(promptBox)).toBeEnabled({ timeout: 2_000 });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // The mock answers after 10 s; a leaked request would apply it by now.
  await page.waitForTimeout(12_000);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await storedGraph(page)).toBe(before);
});

test('a prompt sent before the canvas mounts still renders', async ({ page }) => {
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
    localStorage.removeItem('bpmn-studio.richGraph.v1');
    localStorage.removeItem('bpmn-studio.chat.v1');
  }, MOCK_BASE_URL);
  await page.goto('/');
  await expect(page.locator(promptBox)).toBeEnabled();
  await send(page, 'Create a simple process');
  await expect(page.locator('g.djs-shape[data-element-id="task"]')).toBeVisible({ timeout: 20_000 });
});
