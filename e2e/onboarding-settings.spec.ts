import { test, expect } from '@playwright/test';
import {
  MOCK_BASE_URL,
  openApp,
} from './helpers';
import { storedEval } from './storage';

test('shows the privacy gate before the first prompt', async ({ page }) => {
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

  await expect(page.getByRole('dialog')).toContainText('Before you start');
  await expect(page.getByText(/Prompts and diagram content are sent/i)).toBeVisible();
  await page.getByRole('button', { name: 'I understand' }).click();
  await expect(page.getByRole('dialog')).toContainText('Connect your AI');

  const stored = await storedEval(page, (store) =>
    JSON.parse(store['bpmn-ai-storage'] || '{}').state,
  );
  expect(stored.hasAcknowledgedPrivacy).toBe(true);
});

test('loads a sample diagram without an API key', async ({ page }) => {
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
  await page.getByRole('button', { name: 'I understand' }).click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Connect your AI');
  await dialog.getByRole('button', { name: 'Try a sample first' }).click();

  await expect(page.locator('.djs-element').first()).toBeVisible({ timeout: 15_000 });
  await expect(dialog).toBeHidden();
  await expect(page.locator('textarea[placeholder="Configure API key in settings first"]')).toBeVisible();
});

test('auto-grows the prompt up to its max height', async ({ page }) => {
  await openApp(page);
  const input = page.locator('textarea[placeholder^="Describe"]');
  const initialHeight = (await input.boundingBox())?.height ?? 0;
  await input.fill('line one\nline two\nline three\nline four\nline five\nline six\nline seven');
  await expect
    .poll(async () => (await input.boundingBox())?.height ?? 0)
    .toBeGreaterThan(initialHeight + 20);
  const grownHeight = (await input.boundingBox())?.height ?? 0;
  expect(grownHeight).toBeLessThanOrEqual(132);
  await input.fill('one line');
  await expect
    .poll(async () => (await input.boundingBox())?.height ?? 0)
    .toBeLessThan(grownHeight - 20);
});

test('shows the stored provider, tests the connection and clears the API key', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Open settings' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('#provider')).toHaveValue('router');
  await expect(dialog.locator('#base-url')).toHaveValue(MOCK_BASE_URL);
  await expect(dialog.getByPlaceholder('Model ID (e.g. openai/gpt-4o)')).toHaveValue('mock');

  await dialog.locator('#api-key').fill('test-key');
  await dialog.getByRole('button', { name: 'Test connection' }).click();
  await expect(dialog.getByText('Connection OK')).toBeVisible();

  await dialog.getByRole('button', { name: 'Clear stored key' }).click();

  await expect(page.locator('textarea[placeholder="Configure API key in settings first"]')).toBeVisible();
  const stored = await storedEval(page, (store) =>
    JSON.parse(store['bpmn-ai-storage'] || '{}').state,
  );
  expect(stored.apiKey).toBe('');
});

test('forgets the key on close when "Remember key" is off', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Open settings' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Remember key on this browser').uncheck();

  const stores = await page.evaluate(() => ({
    local: JSON.parse(localStorage.getItem('bpmn-ai-storage') || '{}').state,
    session: sessionStorage.getItem('bpmn-ai-session-key'),
  }));
  expect(stores.local.rememberKey).toBe(false);
  expect(stores.local.apiKey).toBe('');
  expect(stores.session).toBe('test-key');
});

test('marks built-in model defaults when the provider list is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'bpmn-ai-storage',
      JSON.stringify({
        state: {
          provider: 'openai',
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

  await expect(page.getByText('Model list unavailable', { exact: false })).toBeVisible();
  await expect(page.locator('#model-float')).toHaveValue('');
});

test('the first-run provider dialog can be closed without a key', async ({ page }) => {
  await page.addInitScript(() => {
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
        },
        version: 0,
      }),
    );
  });
  await page.goto('/');

  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Connect your AI');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
});
