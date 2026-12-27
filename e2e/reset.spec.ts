import { expect, test, type Page } from '@playwright/test';
import { FIXTURE, importCoverage, openApp, submit, resetDiagram as confirmReset } from './helpers';
import { storedEval } from './storage';

async function resetDiagram(page: Page) {
  await confirmReset(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect
    .poll(async () => storedEval(page, (store) => (store['bpmn-studio.richGraph.v2'] ?? null)))
    .toBeNull();
}

const restoreButton = (page: Page) => page.getByRole('button', { name: /^Undo last AI change/ });

test('reset starts a clean session', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);
  // The import leaves the empty canvas as a restore point; the first edit adds the snapshot the button counts.
  await submit(page, 'Add Notify Legal');
  const label = await restoreButton(page).getAttribute('aria-label');
  expect(label).toMatch(/2 saved/);

  await resetDiagram(page);
  await submit(page, 'Create a simple approval process');

  await expect(page.getByRole('dialog')).toHaveCount(0);
  const chat = await storedEval(page, (store) => JSON.parse(store['bpmn-studio.chat.v1'] || '[]'));
  expect(chat).toHaveLength(2);
  // Snapshots survive a reset on purpose; the reset adds the diagram it cleared, the new first diagram the empty canvas.
  await expect(restoreButton(page)).toHaveAttribute('aria-label', /4 saved/);
});

test('restore after reset brings the diagram back', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);
  // A second import snapshots the first one.
  await page.setInputFiles('input[type=file]', FIXTURE);
  await expect(restoreButton(page)).toBeVisible();
  // The state right before the reset comes back, not the one before the last edit.
  await submit(page, 'Add Notify Legal');
  const count = await page.locator('.djs-element').count();

  await resetDiagram(page);
  await restoreButton(page).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Restore diagram' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.djs-element')).toHaveCount(count);

  await submit(page, "Add a 'Billing DB' data store");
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
  const history = await storedEval(page, 
    (store) => JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph.meta.editHistory,
  );
  expect(history).toHaveLength(2);
});

test('reset drops the forms of the old diagram', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: /^Leave request/ }).click();
  await expect(page.locator('.djs-element[data-element-id="lane_hr"]')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Create forms' }).click();
  await expect(page.getByTestId('review-pill')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('review-apply').click();
  await page.getByTestId('form-done').click();
  await expect(page.getByTestId('form-workspace')).toBeHidden();

  const storedForms = () =>
    storedEval(page, (store) => {
      const raw = (store['bpmn-studio.forms.v1'] ?? null);
      return raw ? Object.keys(JSON.parse(raw).forms ?? {}).length : 0;
    });
  await expect.poll(storedForms).toBeGreaterThan(0);

  await resetDiagram(page);
  await expect.poll(storedForms).toBe(0);
});
