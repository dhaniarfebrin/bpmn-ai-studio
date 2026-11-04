import { expect, test } from '@playwright/test';
import { chatLength, importCoverage, openApp, send, waitAssistant } from './helpers';

// "make a PRD" in chat: answered by code (no model call) with a button that opens the requirements document workspace
// on that template. Without a diagram it only says to draw one first.
// Run with `E2E_SERVER=dev bunx playwright test e2e/reqdoc-chat.spec.ts --workers=1`.

test('make a PRD offers a button that opens the document on the PRD template', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);
  let before = await chatLength(page);
  await send(page, 'make a PRD');
  await waitAssistant(page, before);
  await page.getByTestId('chat-open-reqdoc').last().click();
  await expect(page.getByTestId('reqdoc-workspace')).toBeVisible();
  await expect(page.getByTestId('rd-template-prd')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('rd-done').click();
  await expect(page.getByTestId('reqdoc-workspace')).toBeHidden();

  before = await chatLength(page);
  await send(page, 'buat dokumen SRS');
  await waitAssistant(page, before);
  await page.getByTestId('chat-open-reqdoc').last().click();
  await expect(page.getByTestId('reqdoc-workspace')).toBeVisible();
  await expect(page.getByTestId('rd-template-srs')).toHaveAttribute('aria-pressed', 'true');
});

test('make a PRD on an empty canvas answers without a button', async ({ page }) => {
  await openApp(page);
  const before = await chatLength(page);
  await send(page, 'make a PRD');
  await waitAssistant(page, before);
  await expect(page.getByTestId('chat-open-reqdoc')).toHaveCount(0);
  await expect(page.getByText('Draw a diagram first')).toBeVisible();
});
