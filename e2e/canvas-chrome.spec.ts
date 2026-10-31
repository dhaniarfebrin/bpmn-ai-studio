import { expect, test } from '@playwright/test';
import { importCoverage, openApp, openResetConfirm } from './helpers';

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
      await openResetConfirm(page);
      await expect(page.getByRole('heading', { name: 'Reset Diagram' })).toBeVisible();
    });

    test('fit to screen keeps every shape inside the canvas and clear of its chrome', async ({ page }) => {
      await openApp(page);
      await importCoverage(page);
      await page.getByRole('button', { name: 'Show Properties Panel' }).click();
      // Both columns slide for about 300ms; fit once the canvas has its final size.
      await page.waitForTimeout(700);
      await page.getByTitle('Fit to Screen').click();

      const canvas = (await page.locator('.canvas-area').boundingBox())!;
      // Every floating card that is showing: the Assistant (or its small card), the properties card, the top bar
      // pills, the palette, the view cluster and the watermark. A fit keeps the diagram clear of all of them.
      const cards = await page.evaluate(() =>
        [...document.querySelectorAll('[data-chrome], .djs-palette, .bjs-powered-by')]
          .filter((el) => getComputedStyle(el).visibility !== 'hidden')
          .map((el) => {
            const box = el.getBoundingClientRect();
            return { name: el.getAttribute('data-chrome') ?? el.className.toString().split(' ')[0], x: box.x, y: box.y, w: box.width, h: box.height };
          })
          .filter((card) => card.w > 0 && card.h > 0),
      );
      expect(cards.length).toBeGreaterThanOrEqual(5);
      expect(cards.some((card) => card.name === 'right'), 'properties card is among them').toBe(true);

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
        expect(box.x, `${id} inside the canvas`).toBeGreaterThanOrEqual(canvas.x - 1);
        expect(box.x + box.width, `${id} inside the canvas`).toBeLessThanOrEqual(canvas.x + canvas.width + 1);
        expect(box.y + box.height, `${id} inside the canvas`).toBeLessThanOrEqual(canvas.y + canvas.height + 1);
        for (const card of cards) {
          const hit = box.x < card.x + card.w && box.x + box.width > card.x && box.y < card.y + card.h && box.y + box.height > card.y;
          expect(hit, `${id} clear of the ${card.name} card`).toBe(false);
        }
      }
    });
  });
}
