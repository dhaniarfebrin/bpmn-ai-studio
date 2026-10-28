import { test, expect } from '@playwright/test';
import {
  PARTICIPANT_MESSAGE_FIXTURE,
  chatLength,
  importCoverage,
  openApp,
  send,
  submit,
  waitAssistant,
} from './helpers';

test('warns when a group reference has no matching frame', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  await submit(page, 'Put the manual check in a frame without a frame.');
  await expect(page.getByText(/"[^"]+" refers to a group frame that does not exist/)).toBeVisible();
  await expect(page.locator('.bg-red-50')).toHaveCount(0);

  const graph = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph,
  );
  expect(graph.elements.find((element: { type: string }) => element.type.endsWith('Task'))?.group).toBe(
    'Manual Step',
  );
});

test('blocks three link events sharing one link name', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  await send(page, 'Add three links named DUP.');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Apply structural change?');
  await dialog.getByRole('button', { name: 'Apply change' }).click();
  await expect(page.getByText(/link DUP needs exactly one throw and one catch/).first()).toBeVisible();

  const graph = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph,
  );
  expect(graph.elements.some((element: { id: string }) => element.id.startsWith('link_dup_'))).toBe(false);
});

test('warns when a link pair crosses pools', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', PARTICIPANT_MESSAGE_FIXTURE);
  await expect
    .poll(async () => page.evaluate(() => !!localStorage.getItem('bpmn-studio.richGraph.v1')))
    .toBe(true);

  const before = await chatLength(page);
  await send(page, 'Pair a cross-pool link.');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Apply structural change?');
  await dialog.getByRole('button', { name: 'Apply change' }).click();
  await waitAssistant(page, before);
  await expect(page.getByText(/link CROSS pairs events in different pools/)).toBeVisible();
  await expect(page.locator('.bg-red-50')).toHaveCount(0);
});

test('repairs a semantically invalid edit once', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  await submit(page, "Rename 'Manual check' to 'Manual review' and break semantic.");
  const start = await page.evaluate(() => {
    const graph = JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph;
    return graph.elements.find((element: { id: string }) => element.id === 'start');
  });
  expect(start.eventDefinition).toBeUndefined();
  await expect(page.locator('.bg-red-50')).toHaveCount(0);
  await expect(page.locator('.djs-element').first()).toBeVisible();
});
