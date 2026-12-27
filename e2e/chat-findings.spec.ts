import { expect, test, type Page } from '@playwright/test';
import { chatLength, importCoverage, openApp, submit, waitAssistant } from './helpers';
import { storedEval } from './storage';

// A check of the diagram ends with FINDING lines: the app shows them as cards with "Show on diagram" and "Apply".
// E2E_PORT=5421 MOCK_LLM_PORT=4521 bunx playwright test e2e/chat-findings.spec.ts
const names = (page: Page) =>
  storedEval(page, (store) => {
    const elements: { id: string; name: string }[] = JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph.elements;
    return ['manual', 'send'].map((id) => elements.find((element) => element.id === id)?.name);
  });

async function apply(page: Page, card: number) {
  const messages = await chatLength(page);
  await page.getByTestId('chat-finding').nth(card).getByRole('button', { name: /^Apply/ }).click();
  await waitAssistant(page, messages + 1);
}

async function undo(page: Page) {
  await page.getByRole('button', { name: /^Undo last AI change/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Restore diagram' }).click();
}

test('a check shows cards; Show marks the step, each Apply edits it, and Undo restores', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);
  const before = await names(page);
  await submit(page, 'Check all gateways mock-findings');
  const cards = page.getByTestId('chat-finding');
  await expect(cards).toHaveCount(2);
  await expect(page.getByText('FINDING:')).toHaveCount(0);
  expect(await names(page)).toEqual(before);

  // Scroll the canvas away, so only Show can bring the step back into view.
  const shape = page.locator('g.djs-element[data-element-id="manual"]');
  await shape.hover();
  await page.mouse.wheel(0, 3000);
  await expect(shape).not.toBeInViewport();
  await cards.first().getByRole('button', { name: /^Show on diagram/ }).click();
  await expect(shape).toHaveClass(/ai-changed/);
  await expect(shape).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.djs-element.selected')).toHaveCount(0);

  await apply(page, 0);
  await expect.poll(() => names(page)).toEqual(['Verify request', before[1]]);
  await apply(page, 1);
  await expect.poll(() => names(page)).toEqual(['Verify request', 'Notify applicant']);

  await page.reload();
  await expect(cards).toHaveCount(2);
  // The chat is restored before the canvas; Undo needs the diagram drawn.
  await expect(shape).toBeVisible();

  await undo(page);
  await expect.poll(() => names(page)).toEqual(['Verify request', before[1]]);
  await undo(page);
  await expect.poll(() => names(page)).toEqual(before);
});
