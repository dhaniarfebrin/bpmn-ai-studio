import { expect, test, type Page } from '@playwright/test';
import { PARTICIPANT_SELECTOR, PARTICIPANT_MESSAGE_FIXTURE, chatLength, openApp, submit, waitAssistant } from './helpers';
import { storedEval } from './storage';

const participants = (page: Page) => page.locator(PARTICIPANT_SELECTOR);

// The pool's own label, not the text of the elements nested inside it.
const participantLabel = (page: Page, name: string) =>
  participants(page).locator(':scope > .djs-visual text', { hasText: name });

const storedGraph = (page: Page) =>
  storedEval(page, (store) => JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph);

const undoButton = (page: Page) => page.getByRole('button', { name: /^Undo last AI change/ });

// "rename the pool" on a two-pool diagram is ambiguous: the assistant asks
// which pool, changes nothing, and a picked option resolves the edit.
test('an ambiguous request asks which pool, and a picked option renames that pool', async ({ page, context }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', PARTICIPANT_MESSAGE_FIXTURE);
  await expect(participants(page)).toHaveCount(2);
  await expect
    .poll(async () => storedEval(page, (store) => !!store['bpmn-studio.richGraph.v2']))
    .toBe(true);
  const before = await storedGraph(page);
  const undoCount = await undoButton(page).count();

  await submit(page, 'rename the pool to Partner');
  const options = page.getByRole('group', { name: 'Pick one to continue' });
  await expect(options.getByRole('button')).toHaveText(['Customer', 'Supplier']);
  await expect(page.getByText('Which pool should I rename?')).toBeVisible();

  // Nothing changed: same graph, no snapshot, no error banner, prompt free.
  expect(await storedGraph(page)).toEqual(before);
  await expect(undoButton(page)).toHaveCount(undoCount);
  await expect(page.getByText('API Error')).toHaveCount(0);
  await expect(page.getByText('Diagram Render Warning')).toHaveCount(0);
  await expect(page.locator('textarea[placeholder^="Describe"]')).toBeEditable();

  // Keyboard pick: the follow-up is a normal prompt that names the pool.
  const length = await chatLength(page);
  await options.getByRole('button', { name: 'Supplier' }).focus();
  await page.keyboard.press('Enter');
  await waitAssistant(page, length);
  await expect(page.getByText('rename the pool to Partner — Supplier')).toBeVisible();
  // Focus returns to the prompt box; the answered question's chips go inert.
  await expect(page.locator('textarea[placeholder^="Describe"]')).toBeFocused();
  for (const chip of await options.getByRole('button').all()) await expect(chip).toBeDisabled();
  await expect(participantLabel(page, 'Partner')).toHaveCount(1);
  await expect(participantLabel(page, 'Supplier')).toHaveCount(0);
  await expect(participantLabel(page, 'Customer')).toHaveCount(1);
  const after = await storedGraph(page);
  expect(after.pools.map((pool: { name: string }) => pool.name).sort()).toEqual(['Customer', 'Partner']);
  expect(after.meta.editHistory.at(-1).prompt).toBe('rename the pool to Partner — Supplier');

  // An old message keeps its question and options after a reload. A new page
  // has no init script, so it boots from storage like a reload.
  const reloaded = await context.newPage();
  await reloaded.goto('/');
  // The sheet is part of the page now: it is open after a reload and shows the stored conversation.
  await expect(reloaded.getByTestId('assistant-panel')).toBeVisible();
  await expect(
    reloaded.getByRole('group', { name: 'Pick one to continue' }).getByRole('button'),
  ).toHaveText(['Customer', 'Supplier']);
  for (const chip of await reloaded.getByRole('group', { name: 'Pick one to continue' }).getByRole('button').all()) {
    await expect(chip).toBeDisabled();
  }
  await expect(participantLabel(reloaded, 'Partner')).toHaveCount(1);
});
