import { expect, test, type Page } from '@playwright/test';
import { NESTED_LANES_FIXTURE, PARTICIPANT_SELECTOR, chatLength, importCoverage, openApp, send, submit, waitAssistant } from './helpers';
import { storedEval } from './storage';

const shape = (page: Page, id: string) => page.locator(`.djs-element[data-element-id="${id}"]`).first();
const marked = (page: Page) => page.locator('.djs-container .djs-element.ai-changed');
const ADD = "Add a service task named 'Notify Legal' after 'Manual check' and connect it.";

async function lastReply(page: Page): Promise<string> {
  return storedEval(page, (store) => {
    const chat = JSON.parse(store['bpmn-studio.chat.v1'] || '[]');
    return chat[chat.length - 1]?.display ?? '';
  });
}

async function lastChanges(page: Page): Promise<string[]> {
  return storedEval(page, (store) => {
    const chat = JSON.parse(store['bpmn-studio.chat.v1'] || '[]');
    return (chat[chat.length - 1]?.changes ?? []).map((item: { text: string }) => item.text);
  });
}

async function dragStart(page: Page) {
  const box = await shape(page, 'start').boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 40, { steps: 8 });
  await page.mouse.up();
}

test('an incremental edit marks what it added, names it in the reply, and a manual move clears it', async ({
  page,
}) => {
  await openApp(page);
  await importCoverage(page);
  await expect(marked(page)).toHaveCount(0);

  await submit(page, ADD);

  await expect(shape(page, 'task_notify_legal')).toHaveClass(/ai-changed/);
  await expect(shape(page, 'flow_notify_legal')).toHaveClass(/ai-changed/);
  // Untouched shapes stay plain.
  await expect(shape(page, 'manual')).not.toHaveClass(/ai-changed/);
  await expect(marked(page)).toHaveCount(2);
  // The arrowhead takes the highlight colour too, not only the line.
  const arrowhead = await shape(page, 'flow_notify_legal')
    .locator('marker path')
    .first()
    .evaluate((path) => getComputedStyle(path).fill);
  expect(arrowhead).toBe('rgb(234, 88, 12)');
  const reply = await lastReply(page);
  expect(reply).toContain('Added a Notify Legal service task.');
  // The change list is its own field, not text in the reply.
  expect(reply).not.toContain('Changed:');
  expect(await lastChanges(page)).toEqual([
    'Added step "Notify Legal"',
    'Added connection from "Manual check" to "Notify Legal"',
  ]);
  await expect(page.getByTestId('change-list').last()).toContainText('2 changes');
  await expect(page.getByTestId('change-list').last()).toContainText('Added step "Notify Legal"');

  await dragStart(page);
  await expect(marked(page)).toHaveCount(0);
});

test('the marks fade on their own', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);
  await submit(page, ADD);
  await expect(shape(page, 'task_notify_legal')).toHaveClass(/ai-changed/);
  await expect(marked(page)).toHaveCount(0, { timeout: 10_000 });
});

test('a pool added and then renamed is marked, and restore shows no marks', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', NESTED_LANES_FIXTURE);
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect
    .poll(async () => storedEval(page, (store) => !!store['bpmn-studio.richGraph.v2']))
    .toBe(true);

  const before = await chatLength(page);
  await send(page, 'add an empty pool called Client');
  await page.getByRole('dialog').getByRole('button', { name: 'Apply change' }).click();
  await waitAssistant(page, before);
  await expect(shape(page, 'pool_client')).toHaveClass(/ai-changed/);
  expect(await lastChanges(page)).toContain('Added pool "Client"');

  await submit(page, 'rename the pool Client to Customer');
  await expect(shape(page, 'pool_client')).toHaveClass(/ai-changed/);
  await expect(shape(page, 'pool_main')).not.toHaveClass(/ai-changed/);

  await page.getByRole('button', { name: /^Undo last AI change/ }).click();
  const restore = page.getByRole('dialog');
  await restore.getByRole('button', { name: 'Restore diagram' }).click();
  await expect(restore).toBeHidden();
  await expect(page.locator(PARTICIPANT_SELECTOR).filter({ hasText: 'Client' })).toHaveCount(1);
  await expect(marked(page)).toHaveCount(0);
});
