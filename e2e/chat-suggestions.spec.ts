import { expect, test } from '@playwright/test';
import { chatLength, importCoverage, openApp, submit, waitAssistant } from './helpers';
import { storedEval } from './storage';

// An advice answer ends with a SUGGEST line: the app shows it as a button, and a click sends it as a normal edit.
// E2E_PORT=5421 MOCK_LLM_PORT=4521 bunx playwright test e2e/chat-suggestions.spec.ts
const elementIds = (page: import('@playwright/test').Page) =>
  storedEval(page, (store) => JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph.elements.map((e: { id: string }) => e.id));

test('an advice answer shows its suggestion as a button; a click edits the diagram and Undo restores it', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);
  const before = await elementIds(page);
  await submit(page, 'Suggest improvements for this process mock-suggest');
  const button = page.getByTestId('chat-suggestion');
  await expect(button).toHaveCount(1);
  await expect(button).toHaveText('Notify Legal after the first task');
  // The SUGGEST line never shows as text, and the answer changed nothing.
  await expect(page.getByText('SUGGEST:')).toHaveCount(0);
  expect(await elementIds(page)).toEqual(before);

  const messages = await chatLength(page);
  await button.click();
  await waitAssistant(page, messages + 1);
  expect(await elementIds(page)).toContain('task_notify_legal');

  await page.getByRole('button', { name: /^Undo last AI change/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Restore diagram' }).click();
  await expect.poll(() => elementIds(page)).toEqual(before);
});
