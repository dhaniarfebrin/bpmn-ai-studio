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

      const palette = await page.locator('.djs-palette').boundingBox();
      const toolbar = await page.getByTitle('Zoom In').locator('xpath=..').boundingBox();
      const canvas = await page.locator('.canvas-area').boundingBox();
      const dock = await page.getByTestId('assistant-dock').boundingBox();
      expect(palette && toolbar && canvas && dock).toBeTruthy();
      // The Assistant (sheet, or the 48px rail when Properties took the screen below 1280px) is a column beside the canvas.
      expect(canvas!.x, 'canvas starts right of the Assistant').toBeGreaterThanOrEqual(dock!.x + dock!.width - 1);
      expect(toolbar!.x, 'view cluster inside the canvas').toBeGreaterThanOrEqual(canvas!.x);
      expect(toolbar!.x + toolbar!.width, 'view cluster inside the canvas').toBeLessThanOrEqual(canvas!.x + canvas!.width);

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
        expect(box.x, `${id} inside the canvas`).toBeGreaterThanOrEqual(canvas!.x - 1);
        expect(box.x + box.width, `${id} inside the canvas`).toBeLessThanOrEqual(canvas!.x + canvas!.width + 1);
        expect(box.y + box.height, `${id} inside the canvas`).toBeLessThanOrEqual(canvas!.y + canvas!.height + 1);
        // The view cluster is a bottom-right pill: a shape clears it by sitting above or left of it.
        expect(
          box.y + box.height <= toolbar!.y + 1 || box.x + box.width <= toolbar!.x + 1,
          `${id} clear of the view cluster`,
        ).toBe(true);
      }
    });
  });
}
