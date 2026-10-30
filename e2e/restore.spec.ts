import { test, expect } from '@playwright/test';
import {
  importCoverage,
  openApp,
  send,
  submit,
} from './helpers';

test('restores a manual canvas edit after reload', async ({ page, context }) => {
  await openApp(page);
  await importCoverage(page);

  const shape = page.locator('.djs-element[data-element-id="manual"]').first();
  const before = await shape.boundingBox();
  expect(before).not.toBeNull();
  if (!before) return;

  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2 + 130, before.y + before.height / 2 + 35, {
    steps: 10,
  });
  await page.mouse.up();
  await page.waitForTimeout(600);

  await expect
    .poll(async () =>
      page.evaluate(() => !!localStorage.getItem('bpmn-studio.canvasDraft.v1')),
    )
    .toBe(true);

  const moved = await shape.boundingBox();
  expect(moved).not.toBeNull();
  if (!moved) return;

  // A new page has no init script, so it loads the graph and manual draft from
  // storage exactly like a reload would.
  const restoredPage = await context.newPage();
  await restoredPage.goto('/');
  await expect(restoredPage.locator('.djs-element[data-element-id="manual"]').first()).toBeVisible();
  await expect
    .poll(async () => {
      const box = await restoredPage
        .locator('.djs-element[data-element-id="manual"]')
        .first()
        .boundingBox();
      return box ? Math.abs(box.x - moved.x) : 999;
    })
    .toBeLessThan(5);

  const restored = await restoredPage
    .locator('.djs-element[data-element-id="manual"]')
    .first()
    .boundingBox();
  expect(restored).not.toBeNull();
  if (!restored) return;
  expect(Math.abs(restored.y - moved.y)).toBeLessThan(5);
  await restoredPage.close();
});

test('restores the diagram before an applied AI edit', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  await send(page, "Add a service task named 'Notify Legal' after 'Manual check' and connect it.");

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const graph = JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v2') || 'null').graph;
        return graph.elements.some((element: { id: string }) => element.id === 'task_notify_legal');
      }),
    )
    .toBe(true);

  await page.getByRole('button', { name: /^Undo last AI change/ }).click();
  const restoreDialog = page.getByRole('dialog');
  await expect(restoreDialog).toContainText('Restore previous diagram?');
  // Restore can be redone, so it is not drawn as a destructive action.
  await expect(restoreDialog.getByRole('button', { name: 'Restore diagram' })).not.toHaveClass(/bg-red-/);
  await restoreDialog.getByRole('button', { name: 'Restore diagram' }).click();
  await expect(restoreDialog).toBeHidden();

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const graph = JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v2') || 'null').graph;
        return graph.elements.some((element: { id: string }) => element.id === 'task_notify_legal');
      }),
    )
    .toBe(false);

  // Undo the restore itself.
  await page.getByRole('button', { name: 'Redo AI change' }).click();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const graph = JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v2') || 'null').graph;
        return graph.elements.some((element: { id: string }) => element.id === 'task_notify_legal');
      }),
    )
    .toBe(true);
});

test('keeps a manual canvas deletion when the assistant edits', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  const shape = page.locator('.djs-element[data-element-id="manual"]').first();
  await shape.click();
  await page.keyboard.press('Delete');
  await expect(shape).toHaveCount(0);
  await expect
    .poll(async () =>
      page.evaluate(() => !!localStorage.getItem('bpmn-studio.canvasDraft.v1')),
    )
    .toBe(true);

  await submit(page, "Add a service task named 'Notify Legal' after 'Manual check' and connect it.");
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const graph = JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v2') || 'null').graph;
        return graph.elements.some((element: { id: string }) => element.id === 'manual');
      }),
    )
    .toBe(false);
});
