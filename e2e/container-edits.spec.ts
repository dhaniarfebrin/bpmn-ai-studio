import { expect, test, type Page } from '@playwright/test';
import { NESTED_LANES_FIXTURE, chatLength, openApp, send, submit, waitAssistant } from './helpers';

const participants = (page: Page) => page.locator('g.djs-shape[data-element-id^="Participant"]');

const storedPoolNames = (page: Page) =>
  page.evaluate(() => {
    const graph = JSON.parse(localStorage.getItem('bpmn-studio.richGraph.v1') || 'null').graph;
    return (graph.pools ?? []).map((pool: { name: string }) => pool.name);
  });

// Pools, lanes and the process name are outside element ops. An edit that
// changes only them must still reach the canvas and survive a reload.
test('container-only edits reach the canvas, survive reload and undo', async ({ page, context }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', NESTED_LANES_FIXTURE);
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect
    .poll(async () => page.evaluate(() => !!localStorage.getItem('bpmn-studio.richGraph.v1')))
    .toBe(true);
  await expect(participants(page)).toHaveCount(1);

  // Adding a pool is structural, so the review names it before applying.
  const before = await chatLength(page);
  await send(page, 'add an empty pool called Client');
  const review = page.getByRole('dialog');
  await expect(review).toContainText('Added pool "Client"');
  await review.getByRole('button', { name: 'Apply change' }).click();
  await waitAssistant(page, before);
  await expect(participants(page)).toHaveCount(2);
  await expect(participants(page).filter({ hasText: 'Client' })).toHaveCount(1);

  // A rename is not structural: it applies without a review.
  await submit(page, 'rename the pool Client to Customer');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(participants(page).filter({ hasText: 'Customer' })).toHaveCount(1);
  await expect(participants(page).filter({ hasText: 'Client' })).toHaveCount(0);

  // A new page has no init script, so it boots from storage like a reload.
  const reloaded = await context.newPage();
  await reloaded.goto('/');
  await expect(participants(reloaded)).toHaveCount(2);
  await expect(participants(reloaded).filter({ hasText: 'Customer' })).toHaveCount(1);
  expect(await storedPoolNames(reloaded)).toContain('Customer');

  await reloaded.getByRole('button', { name: /^Undo last AI change/ }).click();
  const restore = reloaded.getByRole('dialog');
  await restore.getByRole('button', { name: 'Restore diagram' }).click();
  await expect(restore).toBeHidden();
  await expect(participants(reloaded).filter({ hasText: 'Client' })).toHaveCount(1);
  await expect(participants(reloaded).filter({ hasText: 'Customer' })).toHaveCount(0);
  await expect.poll(() => storedPoolNames(reloaded)).toContain('Client');
});
