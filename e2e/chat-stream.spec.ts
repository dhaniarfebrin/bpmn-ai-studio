import { expect, test } from '@playwright/test';
import { chatLength, importCoverage, openApp, send, waitAssistant } from './helpers';

// A plain answer shows while it is written, without its FINDING line, and ends as one message with one card.
// E2E_PORT=5421 MOCK_LLM_PORT=4521 bunx playwright test e2e/chat-stream.spec.ts
test('an answer appears while it is written and ends as one message with a card', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);
  // Every text the panel ever held: a marker that flashes for one update is caught too.
  await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="assistant-panel"]')!;
    new MutationObserver(() => {
      if (panel.textContent?.includes('FINDING')) document.body.dataset.leaked = 'true';
    }).observe(panel, { subtree: true, childList: true, characterData: true });
  });
  const before = await chatLength(page);
  await send(page, 'Walk me through it mock-answer-slow');
  await expect(page.getByTestId('answer-draft')).toContainText('The request is checked first.');
  await expect(page.getByRole('status').filter({ hasText: 'Generating' })).toBeVisible();

  await waitAssistant(page, before + 1);
  await expect(page.getByTestId('answer-draft')).toHaveCount(0);
  await expect(page.getByText('The request is checked first.')).toHaveCount(1);
  await expect(page.getByTestId('chat-finding')).toHaveCount(1);
  expect(await chatLength(page)).toBe(before + 2);
  await expect(page.locator('body')).not.toHaveAttribute('data-leaked');
});

test('scrolling up while an answer is written keeps the place, also when the answer ends', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 520 });
  await openApp(page);
  await importCoverage(page);
  for (let i = 0; i < 3; i++) {
    const length = await chatLength(page);
    await send(page, 'What does the timer do?');
    await waitAssistant(page, length + 1);
  }
  const before = await chatLength(page);
  await send(page, 'Walk me through it mock-answer-slow');
  await expect(page.getByTestId('answer-draft')).toBeVisible();
  const list = page.locator('.assistant-scroll');
  const gap = () => list.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
  await expect.poll(gap).toBeLessThan(9);

  await list.hover();
  await page.mouse.wheel(0, -150);
  await expect.poll(gap).toBeGreaterThan(100);
  const top = await list.evaluate((el) => el.scrollTop);
  await expect(page.getByTestId('answer-draft')).toBeVisible();
  await waitAssistant(page, before + 1);
  await expect(page.getByTestId('chat-finding')).toHaveCount(1);
  expect(Math.abs((await list.evaluate((el) => el.scrollTop)) - top)).toBeLessThan(60);
  expect(await gap()).toBeGreaterThan(100);
});
