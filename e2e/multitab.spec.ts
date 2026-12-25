import { expect, test } from '@playwright/test';
import { openApp, send, submit } from './helpers';
import { diagramIdByName, readKey, writeKey } from './storage';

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

  // Tab B is stale itself from A's chat write and its dialog blocks the page: reload it, then it creates and
  // opens diagram Y through the Diagrams modal, so the other tab hears about it in either storage.
  await other.getByRole('dialog').getByRole('button', { name: 'Reload' }).click();
  await expect(other.locator('textarea[placeholder^="Describe"]')).toBeVisible();
  await other.getByRole('button', { name: 'Open diagrams' }).click();
  await other.getByLabel('New diagram name').fill('Second');
  await other.getByRole('button', { name: 'New diagram', exact: true }).click();
  await expect(other.getByRole('button', { name: 'Open diagrams' })).toContainText('Second');
  await expect.poll(() => diagramIdByName(other, 'Second')).toBeTruthy();
  const yId = (await diagramIdByName(other, 'Second')) as string;
  await expect(page.getByRole('dialog')).toContainText('This diagram changed in another tab');

  const draftKey = `bpmn-studio.canvasDraft.v1@${yId}`;
  await writeKey(other, draftKey, 'sentinel-draft');

  // The mock answers after 10 s; an unguarded tab A would write that result into Y by now.
  await page.waitForTimeout(12_000);

  const read = (key: string) => readKey(other, key);
  expect(await read(`bpmn-studio.richGraph.v2@${yId}`)).toBeNull();
  expect(await read(`bpmn-studio.chat.v1@${yId}`)).toBeNull();
  expect(await read(`bpmn-studio.graphSnapshots.v2@${yId}`)).toBeNull();
  expect(await read(draftKey)).toBe('sentinel-draft');
  // The request was aborted, so X did not receive the result either.
  expect(await read('bpmn-studio.richGraph.v2')).toBeNull();
});
