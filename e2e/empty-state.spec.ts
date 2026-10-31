import { expect, test } from '@playwright/test';
import { openApp, submit } from './helpers';

const EXAMPLE =
  'Customer places an order online. The warehouse packs and ships it. Finance sends the invoice. If the item is out of stock, notify the customer and cancel the order.';

test('empty state offers examples and hides after the first diagram', async ({ page }) => {
  await openApp(page);
  await expect(page.getByRole('heading', { name: 'Start with an example' })).toBeVisible();
  await expect(page.getByTestId('assistant-panel').getByRole('button', { name: EXAMPLE })).toBeVisible();
  const example = page.getByRole('button', { name: EXAMPLE });
  await expect(example).toBeVisible();
  await example.click();
  const input = page.locator('textarea[placeholder^="Describe"]');
  await expect(input).toHaveValue(EXAMPLE);
  await submit(page, EXAMPLE);
  // The examples were in the sheet's empty state; with a diagram the conversation replaces them.
  await expect(page.getByRole('heading', { name: 'Start with an example' })).toBeHidden();
  await expect(example).toBeHidden();
});
