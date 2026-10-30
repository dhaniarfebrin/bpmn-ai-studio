import { expect, test } from '@playwright/test';
import { openApp, send, submit } from './helpers';

test('warns the other tab when one tab changes the diagram, and reload recovers', async ({ context, page }) => {
  await openApp(page);
  const other = await context.newPage();
  await other.goto('/');
  await expect(other.locator('textarea[placeholder^="Describe"]')).toBeVisible();
  await expect(other.getByRole('dialog')).toHaveCount(0);

  await submit(page, 'Create a simple approval process.');

  const dialog = other.getByRole('dialog');
  await expect(dialog).toContainText('This diagram changed in another tab');
  await expect(dialog).toContainText('Reload this tab to continue without overwriting that work.');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await other.keyboard.press('Escape');
  await expect(dialog).toBeVisible();

  await dialog.getByRole('button', { name: 'Reload' }).click();
  await expect(other.locator('.djs-element').first()).toBeVisible();
  await expect(other.getByRole('dialog')).toHaveCount(0);
});

test('a stale tab never writes into the diagram another tab switched to', async ({ context, page }) => {
  await openApp(page);
  const other = await context.newPage();
  await other.goto('/');
  await expect(other.locator('textarea[placeholder^="Describe"]')).toBeVisible();

  // Tab A starts a slow generation on diagram X (the default one).
  await send(page, 'mock-slow Create a simple approval process.');
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible();

  // Tab B (already stale itself from A's chat write, which does not matter here) creates and
  // opens diagram Y: the same workspace-index write the Diagrams modal makes.
  const yId = 'dYtab';
  await other.evaluate((id) => {
    const key = 'bpmn-studio.workspace.v1';
    const state = JSON.parse(localStorage.getItem(key) || 'null') ?? {
      version: 1,
      activeId: 'default',
      diagrams: [{ id: 'default', name: 'Untitled diagram', updatedAt: new Date(0).toISOString() }],
    };
    state.diagrams.push({ id, name: 'Second', updatedAt: new Date().toISOString() });
    state.activeId = id;
    localStorage.setItem(key, JSON.stringify(state));
  }, yId);
  await expect(page.getByRole('dialog')).toContainText('This diagram changed in another tab');

  const draftKey = `bpmn-studio.canvasDraft.v1@${yId}`;
  await other.evaluate((key) => localStorage.setItem(key, 'sentinel-draft'), draftKey);

  // The mock answers after 10 s; an unguarded tab A would write that result into Y by now.
  await page.waitForTimeout(12_000);

  const read = (key: string) => other.evaluate((k) => localStorage.getItem(k), key);
  expect(await read(`bpmn-studio.richGraph.v1@${yId}`)).toBeNull();
  expect(await read(`bpmn-studio.richGraph.v2@${yId}`)).toBeNull();
  expect(await read(`bpmn-studio.chat.v1@${yId}`)).toBeNull();
  expect(await read(`bpmn-studio.graphSnapshots.v1@${yId}`)).toBeNull();
  expect(await read(draftKey)).toBe('sentinel-draft');
  // The request was aborted, so X did not receive the result either.
  expect(await read('bpmn-studio.richGraph.v1')).toBeNull();
  expect(await read('bpmn-studio.richGraph.v2')).toBeNull();
});
