import { expect, test, type Page } from '@playwright/test';
import { FIXTURE, importCoverage, openApp, submit } from './helpers';

async function resetDiagram(page: Page) {
  await page.getByTitle('Reset Diagram').dispatchEvent('click');
  await page.getByRole('dialog').getByRole('button', { name: 'Reset Diagram' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect
    .poll(async () => page.evaluate(() => localStorage.getItem('bpmn-studio.richGraph.v1')))
    .toBeNull();
}

const restoreButton = (page: Page) => page.getByRole('button', { name: /^Restore previous diagram/ });

test('reset starts a clean session', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);
  // The first edit saves the snapshot the restore button counts.
  await submit(page, 'Add Notify Legal');
  const label = await restoreButton(page).getAttribute('aria-label');
  expect(label).toMatch(/1 saved/);

  await resetDiagram(page);
  await submit(page, 'Create a simple approval process');

  await expect(page.getByRole('dialog')).toHaveCount(0);
  const chat = await page.evaluate(() => JSON.parse(localStorage.getItem('bpmn-studio.chat.v1') || '[]'));
  expect(chat).toHaveLength(2);
  await expect(restoreButton(page)).toHaveAttribute('aria-label', label as string);
});

test('restore after reset brings the diagram back', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);
  // A second import snapshots the first one.
  await page.setInputFiles('input[type=file]', FIXTURE);
  await expect(restoreButton(page)).toBeVisible();
  const count = await page.locator('.djs-element').count();

  await resetDiagram(page);
  await restoreButton(page).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Restore diagram' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.djs-element')).toHaveCount(count);

  await submit(page, 'Add Notify Legal');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a manual edit keeps edit history', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);
  await submit(page, 'Add Notify Legal');

  const shape = page.locator('.djs-element[data-element-id="manual"]').first();
  const before = await shape.boundingBox();
  expect(before).not.toBeNull();
  if (!before) return;
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2 + 120, before.y + before.height / 2 + 40, {
    steps: 10,
  });
  await page.mouse.up();
  await page.waitForTimeout(300);

  await submit(page, "Add a 'Billing DB' data store");
  const history = await page.evaluate(
    () => JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph.meta.editHistory,
  );
  expect(history).toHaveLength(2);
});
