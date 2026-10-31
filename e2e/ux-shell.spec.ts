import { expect, test } from '@playwright/test';
import { openApp } from './helpers';
import { VIEWPORTS, generate, measure, onTop, openProperties, overlaps, shot } from './ux-helpers';

// The shell: the full-bleed canvas, the top clusters, how the two slot cards share the screen, and that nothing
// the shell owns covers other chrome. Owned by the shell (Stage A/C of the floating-card layout).
// Related files: ux-assistant (Assistant card), ux-chrome (palette, view pill, properties card), ux-notices.

for (const viewport of VIEWPORTS) {
  test.describe(`shell at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });
    const belowOneSheet = viewport.width < 1280;

    for (const withProperties of [false, true]) {
      const state = withProperties ? 'with properties panel' : 'without properties panel';

      // Below 1280px opening Properties minimizes the Assistant: that combination is its own test below.
      const sheetVisible = !(belowOneSheet && withProperties);

      if (sheetVisible) {
        test(`the canvas is full-bleed and the floating pieces overlap nothing, ${state}`, async ({ page }) => {
          await openApp(page);
          await generate(page);
          if (withProperties) await openProperties(page);
          await shot(page, `shell-${withProperties ? 'props' : 'plain'}`);

          const rects = await measure(page);
          for (const name of ['assistant', 'canvas', 'palette', 'zoomToolbar', 'watermark', 'header']) {
            expect(rects[name], `${name} is visible`).toBeTruthy();
          }
          // The canvas fills the whole window; every card floats over it.
          expect(Math.abs(rects.canvas.w - viewport.width), 'canvas is full-bleed (width)').toBeLessThanOrEqual(1);
          expect(Math.abs(rects.canvas.h - viewport.height), 'canvas is full-bleed (height)').toBeLessThanOrEqual(1);
          expect(overlaps(rects, ['assistant', 'palette', 'zoomToolbar', 'watermark', 'header'])).toEqual([]);
          expect(overlaps(rects, ['palette', 'zoomToolbar', 'watermark', 'header'])).toEqual([]);
          if (withProperties) {
            // The properties card floats on the right with the same inset; the view cluster and the watermark
            // stay left of it, and a workable canvas strip stays between the two cards.
            expect(rects.properties, 'properties card is visible').toBeTruthy();
            expect(Math.abs(viewport.width - (rects.properties.x + rects.properties.w) - 12), 'inset from the right edge').toBeLessThanOrEqual(1);
            expect(Math.abs(rects.properties.y - (rects.header.y + rects.header.h))).toBeLessThanOrEqual(1);
            expect(overlaps(rects, ['properties', 'assistant', 'palette', 'zoomToolbar', 'watermark', 'header'])).toEqual([]);
            expect(rects.properties.x - (rects.palette.x + rects.palette.w), 'free canvas between the cards').toBeGreaterThanOrEqual(480);
          }
          expect(rects.rail, 'the small card is hidden while the Assistant is open').toBeUndefined();
        });
      }

      test(`reset button is clickable, ${state}`, async ({ page }) => {
        await openApp(page);
        await generate(page);
        if (withProperties) await openProperties(page);
        // Reset lives in the diagram menu, not in the toolbar.
        await expect(page.getByTitle('Reset Diagram')).toHaveCount(0);
        await page.getByRole('button', { name: 'Open diagrams' }).click();
        const reset = page.getByRole('dialog').getByRole('button', { name: 'Reset Diagram' });
        expect(await onTop(reset), 'reset button is the top element at its centre').toBe(true);
        await reset.click();
        await expect(page.getByRole('heading', { name: 'Reset Diagram' })).toBeVisible();
      });
    }

    test('both cards open from 1280px, one at a time below', async ({ page }) => {
      await openApp(page);
      await generate(page);
      await openProperties(page);
      await shot(page, 'two-sheets');
      const rects = await measure(page);
      expect(rects.properties, 'properties card is open').toBeTruthy();
      expect(overlaps(rects, ['properties', 'header'])).toEqual([]);
      if (belowOneSheet) {
        // Opening Properties minimized the Assistant: the small card is there, the Assistant and its composer are not.
        await expect(page.getByTestId('assistant-panel')).toBeHidden();
        await expect(page.getByTestId('prompt-card')).toBeHidden();
        expect(rects.rail, 'small card is visible').toBeTruthy();
        expect(rects.assistant, 'Assistant card is hidden').toBeUndefined();
        expect(overlaps(rects, ['rail', 'properties', 'header', 'palette', 'zoomToolbar', 'watermark'])).toEqual([]);
        expect(rects.rail.w, 'small card is a button-sized square-ish card').toBeLessThanOrEqual(52);
        // The other way round: opening the Assistant hides Properties.
        await page.getByRole('button', { name: 'Expand assistant panel' }).click();
        await expect(page.getByTestId('assistant-panel')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Show Properties Panel' })).toBeVisible();
      } else {
        await expect(page.getByTestId('assistant-panel')).toBeVisible();
        await expect(page.getByTestId('prompt-card')).toBeVisible();
        expect(rects.assistant, 'Assistant stays open').toBeTruthy();
        expect(overlaps(rects, ['assistant', 'properties', 'palette', 'header'])).toEqual([]);
        expect(rects.properties.x - (rects.palette.x + rects.palette.w), 'free canvas between the cards').toBeGreaterThanOrEqual(480);
      }
    });

    test('the top bar floats as pills on the canvas', async ({ page }) => {
      await openApp(page);
      await generate(page);
      const bar = await page.locator('[data-chrome="top"]').evaluateAll((els) =>
        els.map((el) => {
          const box = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return { x: box.x, y: box.y, w: box.width, h: box.height, radius: parseFloat(style.borderTopLeftRadius), shadow: style.boxShadow };
        }),
      );
      // One pill for the document (name, engine, issues) and three for the actions: file, app, panels.
      expect(bar.length, 'a document pill and three action pills').toBe(4);
      for (const pill of bar) {
        expect(Math.abs(pill.y - 12), 'pill sits 12px from the top').toBeLessThanOrEqual(1);
        expect(Math.abs(pill.h - 40), 'pill is 40px tall').toBeLessThanOrEqual(1);
        expect(pill.radius).toBeGreaterThanOrEqual(12);
        expect(pill.shadow).not.toBe('none');
      }
      expect(Math.abs(bar[0].x - 12), 'document pill sits 12px from the left').toBeLessThanOrEqual(1);
      expect(Math.abs(viewport.width - (bar[3].x + bar[3].w) - 12), 'last pill sits 12px from the right').toBeLessThanOrEqual(1);
      // The three action pills are 8px apart; nothing between the document pill and them: the canvas shows through.
      for (const i of [2, 3]) expect(Math.abs(bar[i].x - (bar[i - 1].x + bar[i - 1].w) - 8), `pills ${i - 1} and ${i} are 8px apart`).toBeLessThanOrEqual(1);
      expect(bar[0].x + bar[0].w + 8).toBeLessThanOrEqual(bar[1].x);
      const solid = await page.getByTestId('app-header').evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(solid, 'no solid bar behind the pills').toBe('rgba(0, 0, 0, 0)');
    });

    test('the Export menu opens above a toast, with every item clickable', async ({ page }) => {
      await openApp(page);
      await generate(page);
      await expect(page.getByTestId('completion-toast')).toBeVisible();
      await page.getByRole('button', { name: 'Export', exact: true }).click();
      for (const item of ['Export BPMN', 'Export SVG', 'Export PNG']) {
        const entry = page.getByRole('menuitem', { name: item });
        await expect(entry).toBeVisible();
        expect(await onTop(entry), `${item} is the top element at its centre`).toBe(true);
      }
    });
  });
}
