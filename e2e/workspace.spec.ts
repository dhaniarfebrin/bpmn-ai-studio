import { expect, test } from '@playwright/test';
import { MOCK_BASE_URL, send, submit } from './helpers';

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
      localStorage.removeItem('bpmn-studio.richGraph.v2');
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

  const readDefault = () =>
    page.evaluate(() => ({
      graph: localStorage.getItem('bpmn-studio.richGraph.v2'),
      graphV1: localStorage.getItem('bpmn-studio.richGraph.v1'),
      chat: localStorage.getItem('bpmn-studio.chat.v1'),
    }));
  const defaultBefore = await readDefault();
  expect(defaultBefore.graph).not.toBeNull();

  const openDiagrams = () => page.getByRole('button', { name: 'Open diagrams' });
  await openDiagrams().click();
  await page.getByLabel('New diagram name').fill('Second');
  await page.getByRole('button', { name: 'New diagram', exact: true }).click();

  await expect(openDiagrams()).toContainText('Second');
  await expect(page.locator('.djs-container')).toBeVisible();
  const secondId = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem('bpmn-studio.workspace.v1') || '{}').diagrams.find(
        (d: { name: string }) => d.name === 'Second',
      ).id as string,
  );
  const secondGraphKey = `bpmn-studio.richGraph.v2@${secondId}`;
  const secondChatKey = `bpmn-studio.chat.v1@${secondId}`;

  // Second starts empty and leaves the default diagram's storage untouched.
  expect(await page.evaluate((k) => localStorage.getItem(k), secondGraphKey)).toBeNull();
  expect(await readDefault()).toEqual(defaultBefore);
  await expect(page.getByText('Create a simple approval process')).toHaveCount(0);
  await expect(task).toHaveCount(0);

  // Work in Second with a different prompt.
  await send(page, 'Create a second process');
  await page.waitForFunction(
    (k) => JSON.parse(localStorage.getItem(k) || '[]').length === 2,
    secondChatKey,
    { timeout: 20_000 },
  );
  await expect(task).toHaveCount(1);
  expect(await readDefault()).toEqual(defaultBefore);
  const secondGraph = await page.evaluate((k) => localStorage.getItem(k), secondGraphKey);
  expect(secondGraph).toContain('Create a second process');

  // Back to the default diagram: unchanged graph, chat and canvas.
  await openDiagrams().click();
  await page.getByRole('button', { name: 'Open Untitled diagram' }).click();
  await expect(openDiagrams()).toContainText('Untitled diagram');
  await expect(task).toHaveCount(1);
  expect(await readDefault()).toEqual(defaultBefore);
  expect(JSON.parse(defaultBefore.chat as string)).toHaveLength(2);
  expect(defaultBefore.graph).not.toContain('Create a second process');

  // Second kept its own graph and chat.
  await openDiagrams().click();
  await page.getByRole('button', { name: 'Open Second' }).click();
  await expect(openDiagrams()).toContainText('Second');
  await expect(task).toHaveCount(1);
  expect(await page.evaluate((k) => localStorage.getItem(k), secondGraphKey)).toBe(secondGraph);
  expect(
    JSON.parse((await page.evaluate((k) => localStorage.getItem(k), secondChatKey)) as string),
  ).toHaveLength(2);
});

test('renaming the active diagram updates the header name', async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('workspace-seeded')) {
      sessionStorage.setItem('workspace-seeded', '1');
      localStorage.removeItem('bpmn-studio.workspace.v1');
    }
    localStorage.setItem(
      'bpmn-ai-storage',
      JSON.stringify({ state: { hasAcknowledgedPrivacy: true, isConfigured: true, provider: 'router', apiKey: 'k', routerBaseUrl: '', routerModels: [], availableModels: [], propertiesPanelCollapsed: true }, version: 0 }),
    );
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open diagrams' }).click();
  await page.getByRole('button', { name: 'Rename Untitled diagram' }).click();
  await page.getByLabel('Diagram name', { exact: true }).fill('Renamed');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Open diagrams' })).toContainText('Renamed');
});
