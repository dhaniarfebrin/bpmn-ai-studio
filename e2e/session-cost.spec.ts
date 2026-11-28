import { expect, test, type Page } from '@playwright/test';
import { MOCK_BASE_URL, openApp, submit } from './helpers';

const COST_TITLE = "Approximate. Your provider's billing page is the real number.";
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

// DeepSeek's endpoint is fixed in the app, so the browser request is forwarded to the mock server.
async function openOnDeepseek(page: Page) {
  await page.route('https://api.deepseek.com/**', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    const response = await route.fetch({ url: `${MOCK_BASE_URL}/chat/completions` });
    await route.fulfill({ response, headers: { ...response.headers(), ...cors } });
  });
  await page.addInitScript(() => {
    localStorage.setItem(
      'bpmn-ai-storage',
      JSON.stringify({
        state: {
          provider: 'deepseek',
          apiKey: 'test-key',
          isConfigured: true,
          hasAcknowledgedPrivacy: true,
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
}

test('shows the session cost of a priced model', async ({ page }) => {
  await openOnDeepseek(page);
  await submit(page, 'Create a simple order process');
  await expect(page.getByTitle('Tokens used by the last request')).toHaveText('150 tok');
  // 120 in + 30 out at deepseek-flash peak rates is far below one cent.
  await expect(page.getByTitle(COST_TITLE)).toHaveText('< $0.01 this session');
});

test('shows tokens but no cost for a model without a price', async ({ page }) => {
  await openApp(page);
  await submit(page, 'Create a simple order process');
  await expect(page.getByTitle('Tokens used by the last request')).toHaveText('150 tok');
  await expect(page.getByTitle(COST_TITLE)).toHaveCount(0);
});
