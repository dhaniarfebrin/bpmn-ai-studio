import { expect, test, type Page } from '@playwright/test';
import { PARTICIPANT_SELECTOR, NESTED_LANES_FIXTURE, chatLength, openApp, send, submit, waitAssistant } from './helpers';
import { storedEval } from './storage';

const participants = (page: Page) => page.locator(PARTICIPANT_SELECTOR);

// The pool's own label, not the text of the lanes and tasks nested inside it.
const participantLabel = (page: Page, name: string) =>
  participants(page).locator(':scope > .djs-visual text', { hasText: name });

const storedPoolNames = (page: Page) =>
  storedEval(page, (store) => {
    const graph = JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph;
    return (graph.pools ?? []).map((pool: { name: string }) => pool.name);
  });

// Pools, lanes and the process name are outside element ops. An edit that
// changes only them must still reach the canvas and survive a reload.
test('container-only edits reach the canvas, survive reload and undo', async ({ page, context }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', NESTED_LANES_FIXTURE);
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect
    .poll(async () => storedEval(page, (store) => !!store['bpmn-studio.richGraph.v2']))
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

// The user's flow: draw an empty pool by hand, then ask the model to name it.
// A rename moves nothing, so it must offer to keep positions, not discard them.
test('naming a hand-drawn pool offers to preserve positions, keeps the drawn pool and survives reload', async ({ page, context }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', NESTED_LANES_FIXTURE);
  await expect(participants(page)).toHaveCount(1);
  await expect
    .poll(async () => storedEval(page, (store) => !!store['bpmn-studio.richGraph.v2']))
    .toBe(true);

  // Zoom out so the space below the pool is clear of the chat panel.
  await page.getByTitle('Zoom Out').click();
  await page.getByTitle('Zoom Out').click();
  const pool = await participants(page).first().boundingBox();
  expect(pool).not.toBeNull();
  if (!pool) return;
  await page.locator('.djs-palette .bpmn-icon-participant').click();
  await page.mouse.move(pool.x + pool.width / 2, pool.y + pool.height + 80, { steps: 5 });
  await page.mouse.click(pool.x + pool.width / 2, pool.y + pool.height + 80);
  await expect(participants(page)).toHaveCount(2);
  await expect
    .poll(async () => storedEval(page, (store) => !!store['bpmn-studio.canvasDraft.v1']))
    .toBe(true);

  const before = await chatLength(page);
  await send(page, 'rename the empty pool to Client');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Preserve manual positions?');
  await dialog.getByRole('button', { name: 'Apply and preserve positions' }).click();
  await waitAssistant(page, before);
  await expect(participants(page)).toHaveCount(2);
  await expect(participantLabel(page, 'Client')).toHaveCount(1);

  const reloaded = await context.newPage();
  await reloaded.goto('/');
  await expect(participants(reloaded)).toHaveCount(2);
  await expect(participantLabel(reloaded, 'Client')).toHaveCount(1);
  expect(await storedPoolNames(reloaded)).toContain('Client');
});
