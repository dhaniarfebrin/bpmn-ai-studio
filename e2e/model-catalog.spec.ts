import fs from 'node:fs';
import { expect, test } from '@playwright/test';
import { storedEval } from './storage';

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
// Docs-derived list (see the note in the file), not a live capture.
const OPENAI_MODELS = fs.readFileSync('src/lib/fixtures/models/openai.json', 'utf8');

test('saving OpenAI settings defaults to gpt-6-luna and hides non-chat models', async ({ page }) => {
  await page.route('https://api.openai.com/v1/models', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: OPENAI_MODELS });
  });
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
  await expect(page.locator('textarea[placeholder^="Describe"]')).toBeVisible();

  await page.getByRole('button', { name: 'Open settings' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('#api-key').fill('test-key');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();

  const select = page.locator('#model-float');
  await expect(select.locator('option[value=""]')).toHaveText('Default: gpt-6-luna');
  await expect(select.locator('option[value="gpt-6-luna"]')).toHaveCount(1);
  await expect(select.locator('option[value="gpt-4.1"]')).toContainText('deprecated');
  for (const dropped of ['gpt-transcribe', 'gpt-realtime', 'gpt-realtime-mini', 'gpt-image-1']) {
    await expect(select.locator(`option[value="${dropped}"]`)).toHaveCount(0);
  }
});

test('saving a DeepSeek key that /models rejects does not store it', async ({ page }) => {
  await page.route('https://api.deepseek.com/models', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    await route.fulfill({ status: 401, contentType: 'application/json', headers: cors, body: '{}' });
  });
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
    if (!sessionStorage.getItem('e2e-fresh')) {
      sessionStorage.setItem('e2e-fresh', '1');
      localStorage.removeItem('bpmn-studio.richGraph.v2');
      localStorage.removeItem('bpmn-studio.chat.v1');
    }
  });
  await page.goto('/');

  const dialog = page.getByRole('dialog');
  await dialog.locator('#api-key').fill('bad-key');
  await dialog.getByRole('button', { name: 'Connect' }).click();

  await expect(dialog.getByText('The key was not saved.')).toBeVisible();
  const stored = await storedEval(page, (store) => JSON.parse(store['bpmn-ai-storage'] || '{}').state);
  expect(stored.apiKey).toBe('');
  expect(stored.isConfigured).toBe(false);
});
