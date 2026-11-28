import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { MOCK_BASE_URL, openApp, send, submit } from './helpers';
import { diagramIdByName, readKey, storedEval } from './storage';

const PROCESS_WITH_TASK = path.resolve('e2e/fixtures/business-rule.bpmn');
const DECISIONS = path.resolve('src/lib/fixtures/dmn/full.dmn'); // two decisions: Risk and Label

// The decisions of a diagram, imported through the top bar; the workspace opens on them and is closed again.
async function importDecisions(page: Page) {
  await page.setInputFiles('input[type=file]', DECISIONS);
  await expect(page.getByTestId('dmn-workspace')).toBeVisible();
  await page.getByTestId('dmn-back').click();
  await expect(page.getByTestId('dmn-workspace')).toBeHidden();
  await expect(page.getByTestId('decisions-count')).toHaveText('2');
}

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
    storedEval(page, (store) => ({
      graph: (store['bpmn-studio.richGraph.v2'] ?? null),
      chat: (store['bpmn-studio.chat.v1'] ?? null),
    }));
  // The graph and the chat are stored with a short delay: wait for both before taking the baseline.
  await expect
    .poll(async () => {
      const stored = await readDefault();
      return stored.graph !== null && JSON.parse(stored.chat ?? '[]').length === 2;
    })
    .toBe(true);
  const defaultBefore = await readDefault();

  const openDiagrams = () => page.getByRole('button', { name: 'Open diagrams' });
  await openDiagrams().click();
  await page.getByLabel('New diagram name').fill('Second');
  await page.getByRole('button', { name: 'New diagram', exact: true }).click();

  await expect(openDiagrams()).toContainText('Second');
  await expect(page.locator('.djs-container')).toBeVisible();
  await expect.poll(() => diagramIdByName(page, 'Second')).toBeTruthy();
  const secondId = (await diagramIdByName(page, 'Second')) as string;
  const secondGraphKey = `bpmn-studio.richGraph.v2@${secondId}`;
  const secondChatKey = `bpmn-studio.chat.v1@${secondId}`;

  // Second starts empty and leaves the default diagram's storage untouched.
  expect(await readKey(page, secondGraphKey)).toBeNull();
  expect(await readDefault()).toEqual(defaultBefore);
  await expect(page.getByText('Create a simple approval process')).toHaveCount(0);
  await expect(task).toHaveCount(0);

  // Work in Second with a different prompt.
  await send(page, 'Create a second process');
  await expect
    .poll(async () => JSON.parse((await readKey(page, secondChatKey)) || '[]').length, { timeout: 20_000 })
    .toBe(2);
  await expect(task).toHaveCount(1);
  expect(await readDefault()).toEqual(defaultBefore);
  const secondGraph = await readKey(page, secondGraphKey);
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
  expect(await readKey(page, secondGraphKey)).toBe(secondGraph);
  expect(
    JSON.parse((await readKey(page, secondChatKey)) as string),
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

test('a backup carries the decisions: they come back with the diagram imported from it', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', PROCESS_WITH_TASK);
  await expect(page.locator('.djs-element[data-element-id="CheckRisk"]')).toBeVisible();
  await importDecisions(page);

  await page.getByRole('button', { name: 'Open diagrams' }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download backup' }).click();
  const download = await downloadPromise;
  const backup = JSON.parse(await readFile((await download.path()) as string, 'utf8'));
  // The file has the decisions next to the diagram; the backup version is the same as without them.
  expect(backup.version).toBe(2);
  expect(backup.diagrams).toHaveLength(1);
  expect(backup.diagrams[0].dmn.version).toBe(1);
  expect(backup.diagrams[0].dmn.xml).toContain('Decision_risk');
  expect(backup.diagrams[0].dmn.xml).toContain('Decision_label');

  await page.getByLabel('Backup file').setInputFiles((await download.path()) as string);
  await expect(page.getByText('Imported 1 diagram')).toBeVisible();
  await page.getByRole('button', { name: 'Open Untitled diagram (imported)' }).click();
  await expect(page.getByRole('button', { name: 'Open diagrams' })).toContainText('Untitled diagram (imported)');

  // The imported diagram is a new entry: its decisions are in its own keys, and the original keeps its own.
  await expect(page.locator('.djs-element[data-element-id="CheckRisk"]')).toBeVisible();
  await expect(page.getByTestId('decisions-count')).toHaveText('2');
  const keys = await storedEval(page, (store) =>
    Object.keys(store).filter((k) => k.startsWith('bpmn-studio.dmn.v1')),
  );
  expect(keys).toHaveLength(2);
  expect(keys.filter((k) => k.includes('@'))).toHaveLength(1);
  await page.getByTestId('decisions-button').click();
  await expect(page.getByTestId('dmn-workspace')).toBeVisible();
  await page.getByTestId('dmn-view-decision').click();
  await expect(page.getByTestId('dmn-info')).toContainText(/Risk|Label/);
  await expect(page.getByTestId('dmn-card').locator('th[data-col-id]').first()).toBeVisible();
});

test('a decisions-only diagram is backed up and restored too', async ({ page }) => {
  await openApp(page);
  await importDecisions(page);

  await page.getByRole('button', { name: 'Open diagrams' }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download backup' }).click();
  const download = await downloadPromise;
  const backup = JSON.parse(await readFile((await download.path()) as string, 'utf8'));
  expect(backup.diagrams[0].richGraph).toBeNull();
  expect(backup.diagrams[0].dmn.xml).toContain('Decision_risk');

  await page.getByLabel('Backup file').setInputFiles((await download.path()) as string);
  await expect(page.getByText('Imported 1 diagram')).toBeVisible();
  await page.getByRole('button', { name: 'Open Untitled diagram (imported)' }).click();
  await expect(page.getByTestId('decisions-count')).toHaveText('2');
});

test('a second tab goes stale when decisions are written in the first', async ({ context, page }) => {
  await openApp(page);
  const other = await context.newPage();
  await other.goto('/');
  await expect(other.locator('textarea[placeholder^="Describe"]')).toBeVisible();
  await expect(other.getByRole('dialog')).toHaveCount(0);

  await importDecisions(page);

  const dialog = other.getByRole('dialog');
  await expect(dialog).toContainText('This diagram changed in another tab');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Reload brings the first tab's decisions into the stale one.
  await dialog.getByRole('button', { name: 'Reload' }).click();
  await expect(other.getByRole('dialog')).toHaveCount(0);
  await expect(other.getByTestId('decisions-count')).toHaveText('2');
});

test('a decision edited in the workspace also marks the other tab stale', async ({ context, page }) => {
  await openApp(page);
  await page.getByTestId('decisions-button').click();
  await page.getByTestId('dmn-empty-new').click();
  await expect(page.locator('td.output-cell').first()).toBeVisible();
  await page.getByTestId('dmn-back').click();

  const other = await context.newPage();
  await other.goto('/');
  await expect(other.getByTestId('decisions-count')).toHaveText('1');
  await expect(other.getByRole('dialog')).toHaveCount(0);

  await page.getByTestId('decisions-button').click();
  await page.locator('td.output-cell').first().click();
  await page.keyboard.type('"approved"');
  await page.getByTestId('dmn-info').click();

  await expect(other.getByRole('dialog')).toContainText('This diagram changed in another tab');
});
