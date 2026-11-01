import { expect, test, type Page } from '@playwright/test';
import { chatLength, importCoverage, openApp, waitAssistant } from './helpers';

const shape = (page: Page, id: string) => page.locator(`.djs-element[data-element-id="${id}"]`).first();
const label = (page: Page, id: string) => shape(page, id).locator('text').first();
const composer = (page: Page) => page.locator('.assistant-composer textarea');
const chips = (page: Page) => page.getByTestId('selection-chips');

// The placeholder changes while something is selected, so the shared helpers cannot find the box.
async function ask(page: Page, text: string) {
  const before = await chatLength(page);
  await composer(page).fill(text);
  await composer(page).press('Enter');
  await waitAssistant(page, before);
}

test('"rename this" targets the selected step, and the sent message shows what it was about', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  await shape(page, 'send').click();
  await expect(chips(page).getByText('Send notice')).toBeVisible();
  await expect(composer(page)).toHaveAttribute('placeholder', 'Ask about or change the selected item…');

  await ask(page, 'rename this to Verify Request');

  await expect(label(page, 'send')).toContainText('Verify Request');
  await expect(label(page, 'manual')).toContainText('Manual check');
  await expect(label(page, 'recv')).toContainText('Receive reply');
  await expect(page.getByTestId('message-selection')).toContainText('Send notice');
  // The edit is applied, so the old selection is gone and the box asks for a new request.
  await expect(chips(page)).toHaveCount(0);
  await expect(composer(page)).toHaveAttribute('placeholder', /^Describe/);
});

test('removing a chip deselects the step, and the request then carries no selection', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  await shape(page, 'send').click();
  await expect(shape(page, 'send')).toHaveClass(/selected/);
  await page.getByRole('button', { name: 'Remove Send notice from the request' }).click();

  await expect(chips(page)).toHaveCount(0);
  await expect(page.locator('.djs-container .djs-element.selected')).toHaveCount(0);

  await ask(page, 'rename this to Verify Request');
  await expect(page.getByText('Which step should I rename?')).toBeVisible();
  await expect(label(page, 'send')).toContainText('Send notice');
});
