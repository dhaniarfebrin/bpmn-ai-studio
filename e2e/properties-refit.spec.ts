import { expect, test } from '@playwright/test';
import { openApp } from './helpers';
import { openProperties, shapesUnderChrome } from './ux-helpers';

// Opening the Properties card fits the diagram again when the card would cover part of it: the diagram is placed in
// the free canvas even when that takes a zoom below the readable one. A diagram the card does not touch keeps its zoom
// (ux-chrome covers that).
test.use({ viewport: { width: 1440, height: 900 } });

test('a wide diagram is not left under the Properties card', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: /^Leave request/ }).click();
  await expect(page.locator('.djs-element[data-element-id="lane_hr"]')).toBeVisible({
    timeout: 15_000,
  });
  await page.waitForTimeout(800);
  expect(await shapesUnderChrome(page)).toEqual([]);

  await openProperties(page);
  expect(await shapesUnderChrome(page)).toEqual([]);
});
