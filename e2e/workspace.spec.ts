import { expect, test } from '@playwright/test';
import { MOCK_BASE_URL, submit } from './helpers';

test('switching diagrams swaps graph and chat, and switching back restores them', async ({ page }) => {
  // Like openApp, but the default diagram's keys are cleared only on the first load,
  // so the reloads triggered by switching diagrams keep what was saved.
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
    if (!sessionStorage.getItem('workspace-seeded')) {
      sessionStorage.setItem('workspace-seeded', '1');
      localStorage.removeItem('bpmn-studio.richGraph.v1');
      localStorage.removeItem('bpmn-studio.chat.v1');
      localStorage.removeItem('bpmn-studio.workspace.v1');
    }
  }, MOCK_BASE_URL);
  await page.goto('/');
  await expect(page.locator('textarea[placeholder^="Describe"]')).toBeVisible();
  await page.selectOption('#model-float', 'mock');

  // The canvas is lazy-loaded; a prompt sent before it mounts has no modeler to render into.
  await expect(page.locator('.djs-container')).toBeVisible();

  const task = page.locator('.djs-element[data-element-id="task"]');
  await submit(page, 'Create a simple approval process');
  await expect(task).toHaveCount(1);

  await page.getByRole('button', { name: 'Open diagrams' }).click();
  await page.getByLabel('New diagram name').fill('Second');
  await page.getByRole('button', { name: 'New diagram' }).click();

  await expect(page.getByRole('button', { name: 'Open diagrams' })).toContainText('Second');
  await expect(page.locator('.djs-container')).toBeVisible();
  await expect(page.locator('.djs-element[data-element-id="task"]')).toHaveCount(0);
  const secondChat = await page.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith('bpmn-studio.chat.v1@'))
      .map((k) => JSON.parse(localStorage.getItem(k) || '[]').length),
  );
  expect(secondChat.every((n) => n === 0)).toBe(true);

  await page.getByRole('button', { name: 'Open diagrams' }).click();
  await page
    .getByTestId('diagram-row')
    .filter({ hasText: 'Untitled diagram' })
    .getByRole('button', { name: 'Open' })
    .click();

  await expect(page.getByRole('button', { name: 'Open diagrams' })).toContainText('Untitled diagram');
  await expect(page.locator('.djs-element[data-element-id="task"]')).toHaveCount(1);
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem('bpmn-studio.chat.v1') || '[]').length),
  ).toBe(2);
});
