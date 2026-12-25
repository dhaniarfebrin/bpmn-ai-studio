import { expect, test, type Locator, type Page } from '@playwright/test';
import { storedEval } from './storage';

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const viewports = [
  { width: 1440, height: 900 },
  { width: 1280, height: 900 },
  { width: 1024, height: 768 },
  { width: 640, height: 800 },
  { width: 400, height: 700 },
];

async function seed(page: Page, locale: 'en' | 'id', over: Record<string, unknown> = {}) {
  await page.addInitScript(
    ([lang, extra]) => {
      localStorage.setItem(
        'bpmn-ai-storage',
        JSON.stringify({
          state: {
            provider: 'deepseek',
            apiKey: '',
            isConfigured: false,
            hasAcknowledgedPrivacy: true,
            propertiesPanelCollapsed: true,
            availableModels: [],
            routerBaseUrl: '',
            routerModels: [],
            locale: lang,
            ...(extra as object),
          },
          version: 0,
        }),
      );
      sessionStorage.setItem('bpmn-studio.smallScreenDismissed', '1');
      if (!sessionStorage.getItem('e2e-fresh')) {
        sessionStorage.setItem('e2e-fresh', '1');
        localStorage.removeItem('bpmn-studio.richGraph.v2');
        localStorage.removeItem('bpmn-studio.chat.v1');
      }
    },
    [locale, over] as const,
  );
}

// Nothing in the dialog may stick out of the card sideways, and the card itself must not scroll sideways.
async function expectFitsCard(dialog: Locator) {
  const result = await dialog.evaluate((card) => {
    const box = card.getBoundingClientRect();
    const outside = [...card.querySelectorAll('*')]
      .filter((el) => !el.closest('.sr-only') && !el.closest('[hidden]'))
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 0 && (r.right > box.right + 1 || r.left < box.left - 1))
      .map(({ el }) => `${el.tagName}.${String(el.className).slice(0, 40)}`);
    return { scrollWidth: card.scrollWidth, clientWidth: card.clientWidth, left: box.left, right: box.right, outside };
  });
  expect(result.outside).toEqual([]);
  expect(result.scrollWidth).toBeLessThanOrEqual(result.clientWidth);
  expect(result.left).toBeGreaterThanOrEqual(0);
}

async function expectInsideCard(dialog: Locator, target: Locator) {
  await target.scrollIntoViewIfNeeded();
  const card = (await dialog.boundingBox())!;
  const box = (await target.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(card.x - 1);
  expect(box.x + box.width).toBeLessThanOrEqual(card.x + card.width + 1);
}

for (const locale of ['en', 'id'] as const) {
  for (const viewport of viewports) {
    test(`settings dialog stays inside its card (${locale}, ${viewport.width}x${viewport.height})`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await seed(page, locale);
      await page.goto('/');
      const dialog = page.getByRole('dialog');

      // First run: the short "Connect your AI" form; provider fields sit behind "Change".
      await expect(dialog.locator('#api-key')).toBeVisible();
      await expect(dialog.locator('#language')).toHaveCount(0);
      await dialog.getByRole('button', { name: locale === 'en' ? 'Change' : 'Ubah' }).click();
      await expect(dialog.locator('#provider')).toBeVisible();
      await expectFitsCard(dialog);
      await expectInsideCard(dialog, dialog.locator('#provider'));
      await expectInsideCard(dialog, dialog.locator('#api-key'));
      await expectInsideCard(dialog, dialog.getByRole('button').last());

      // Custom router adds a base URL field and model rows.
      await dialog.locator('#provider').selectOption('router');
      await expect(dialog.locator('#base-url')).toBeVisible();
      await expectFitsCard(dialog);
      await dialog.getByRole('button', { name: locale === 'en' ? 'Cancel' : 'Batal' }).click();
      await expect(dialog).toBeHidden();

      // The gear opens Settings on the AI tab; the language lives under General.
      await page.getByRole('button', { name: locale === 'en' ? 'Open settings' : 'Buka pengaturan' }).click();
      await expect(dialog.getByRole('tab', { name: 'AI', selected: true })).toBeVisible();
      await expect(dialog.locator('#api-key')).toBeVisible();
      await expectFitsCard(dialog);
      await expectInsideCard(dialog, dialog.locator('#provider'));
      await expectInsideCard(dialog, dialog.locator('#api-key'));
      await dialog.getByRole('tab', { name: locale === 'en' ? 'General' : 'Umum' }).click();
      await expectInsideCard(dialog, dialog.locator('#language'));
      await expectFitsCard(dialog);
    });
  }
}

for (const locale of ['en', 'id'] as const) {
  test(`a rejected key shows a friendly message inside the card (${locale})`, async ({ page }) => {
    await page.route('https://api.deepseek.com/models', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: cors });
        return;
      }
      await route.fulfill({ status: 401, contentType: 'application/json', headers: cors, body: '{}' });
    });
    await page.setViewportSize({ width: 1024, height: 768 });
    await seed(page, locale);
    await page.goto('/');
    const dialog = page.getByRole('dialog');
    await dialog.locator('#api-key').fill('bad-key');
    await dialog.locator('#api-key').press('Enter');

    const message = dialog.getByText(locale === 'en' ? 'DeepSeek rejected the API key.' : 'DeepSeek menolak API key.');
    await expect(message).toBeVisible();
    await expect(dialog).not.toContainText('Failed to fetch DeepSeek models');
    await expectFitsCard(dialog);
    await expectInsideCard(dialog, message);

    const stored = await storedEval(page, (store) => JSON.parse(store['bpmn-ai-storage'] || '{}').state);
    expect(stored.apiKey).toBe('');
  });

  test(`DeepSeek outage keeps the key and says it was not verified (${locale})`, async ({ page }) => {
    await page.route('https://api.deepseek.com/models', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: cors });
        return;
      }
      await route.fulfill({ status: 503, contentType: 'application/json', headers: cors, body: '{}' });
    });
    await seed(page, locale);
    await page.goto('/');
    const dialog = page.getByRole('dialog');
    await dialog.locator('#api-key').fill('good-key');
    await dialog.locator('#api-key').press('Enter');

    await expect(dialog.getByRole('status').filter({ hasText: 'DeepSeek' })).toBeVisible();
    await expectFitsCard(dialog);
    const stored = await storedEval(page, (store) => JSON.parse(store['bpmn-ai-storage'] || '{}').state);
    expect(stored.apiKey).toBe('good-key');
    expect(stored.isConfigured).toBe(true);

    await dialog.getByRole('button', { name: locale === 'en' ? 'Cancel' : 'Batal' }).click();
    await expect(dialog).toBeHidden();
  });
}

test('the other dialogs still fit their cards', async ({ page }) => {
  for (const viewport of [viewports[1], viewports[4]]) {
    await page.setViewportSize(viewport);
    await seed(page, 'en', { hasAcknowledgedPrivacy: false, apiKey: 'test-key', isConfigured: true });
    await page.goto('/');
    const privacy = page.getByRole('dialog');
    await expect(privacy).toContainText('Before you start');
    await expectFitsCard(privacy);
    await privacy.getByRole('button', { name: 'I understand' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();

    for (const name of ['Send feedback', 'Open diagrams']) {
      await page.getByRole('button', { name }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expectFitsCard(dialog);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    }
  }
});
