import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers';

const heading = (page: Page) => page.getByRole('heading', { name: 'Or start from a template' });

async function openWithoutKey(page: Page) {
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
    localStorage.removeItem('bpmn-studio.richGraph.v2');
    localStorage.removeItem('bpmn-studio.chat.v1');
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'I understand' }).click();
}

test('without an API key, a template loads with its lanes and no model call', async ({ page }) => {
  const modelCalls: string[] = [];
  page.on('request', (request) => {
    if (/\/(chat\/completions|models)(\?|$)/.test(request.url())) modelCalls.push(request.url());
  });
  await openWithoutKey(page);

  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Use a template' }).click();
  await expect(dialog).toBeHidden();
  await expect(heading(page)).toBeVisible();

  await page.getByRole('button', { name: /^Leave request/ }).click();

  await expect(page.locator('.djs-element[data-element-id="lane_hr"]')).toBeVisible({ timeout: 15_000 });
  for (const name of ['Employee', 'Manager', 'HR']) {
    await expect(page.locator('.djs-container svg').getByText(name, { exact: true }).first()).toBeVisible();
  }
  await expect(page.locator('.djs-container svg').getByText('Leave request', { exact: true })).toBeVisible();
  await expect(heading(page)).toBeHidden();
  await expect(page.getByText('Loaded the template "Leave request"').first()).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Dismiss import warnings' })).toHaveCount(0);

  await expect
    .poll(() =>
      page.evaluate(
        () => JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v2') || 'null')?.graph.process.name,
      ),
    )
    .toBe('Leave request');
  expect(modelCalls).toEqual([]);

  // Reset returns to the empty canvas and the templates come back.
  await page.getByTitle('Reset Diagram').dispatchEvent('click');
  await page.getByRole('dialog').getByRole('button', { name: 'Reset Diagram' }).click();
  await expect(heading(page)).toBeVisible();
  await expect(page.locator('.djs-element[data-element-id="lane_hr"]')).toHaveCount(0);
});

test('the purchase order template shows both pools with their message flows', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: /^Purchase order/ }).click();

  await expect(page.locator('.djs-element[data-element-id="lane_supplier"]')).toBeVisible({
    timeout: 15_000,
  });
  for (const name of ['Company', 'Supplier']) {
    await expect(page.locator('.djs-container svg').getByText(name, { exact: true })).toBeVisible();
  }
  await expect(page.locator('.djs-element[data-element-id="m1"]')).toBeAttached();
  await expect(page.locator('.djs-element[data-element-id="m2"]')).toBeAttached();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a double click loads the template once', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: /^Leave request/ }).dblclick();

  await expect(page.locator('.djs-element[data-element-id="lane_hr"]')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(() => JSON.parse(localStorage.getItem('bpmn-studio.chat.v1') || '[]').length),
    )
    .toBe(1);
});
