import { expect, test } from '@playwright/test';
import { importCoverage, openApp } from './helpers';

for (const viewport of [
  { width: 1200, height: 1027 },
  { width: 1280, height: 800 },
]) {
  test.describe(`canvas chrome at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('reset button is reachable with a plain click', async ({ page }) => {
      await openApp(page);
      await importCoverage(page);
      await page.getByRole('button', { name: 'Show Properties Panel' }).click();
      await page.getByTitle('Reset Diagram').click();
      await expect(page.getByRole('heading', { name: 'Reset Diagram' })).toBeVisible();
    });

    test('fit to screen keeps every shape clear of the floating chrome', async ({ page }) => {
      await openApp(page);
      await importCoverage(page);
      await page.getByRole('button', { name: 'Show Properties Panel' }).click();
      await page.getByTitle('Fit to Screen').click();

      const palette = await page.locator('.djs-palette').boundingBox();
      const toolbar = await page.getByTitle('Zoom In').locator('xpath=..').boundingBox();
      const card = await page
        .locator('textarea[placeholder^="Describe"]')
        .locator('xpath=ancestor::div[contains(@class,"absolute")][1]')
        .boundingBox();
      expect(palette && toolbar && card).toBeTruthy();
      const overlaps =
        toolbar!.x < card!.x + card!.width &&
        toolbar!.x + toolbar!.width > card!.x &&
        toolbar!.y < card!.y + card!.height &&
        toolbar!.y + toolbar!.height > card!.y;
      expect(overlaps, 'zoom toolbar clear of prompt card').toBe(false);

      const shapes = page.locator(
        'g.djs-shape:not([data-element-id^="Participant"]):not([data-element-id^="pool_"]):not([data-element-id^="Pool_"]):not([data-element-id^="Lane"])',
      );
      const count = await shapes.count();
      expect(count).toBeGreaterThan(0);
      for (let i = 0; i < count; i++) {
        const shape = shapes.nth(i);
        const id = await shape.getAttribute('data-element-id');
        const box = await shape.locator('.djs-visual').first().boundingBox();
        if (!box) continue;
        expect(box.x, `${id} right of palette`).toBeGreaterThanOrEqual(palette!.x + palette!.width - 1);
        expect(box.y + box.height, `${id} above prompt card`).toBeLessThanOrEqual(card!.y + 1);
        expect(box.x + box.width, `${id} left of toolbar`).toBeLessThanOrEqual(toolbar!.x + 1);
      }
    });
  });
}
