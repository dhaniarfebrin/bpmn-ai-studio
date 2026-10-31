import { expect, test } from '@playwright/test';
import { openApp } from './helpers';
import { VIEWPORTS, generate, hit, measure, onTop, openProperties, overlaps, pushUnderChrome, shapesUnderChrome, shot } from './ux-helpers';

// The chrome over the bpmn-js canvas: palette pill, view pill, watermark, properties card and its re-fit.
// Owned by the diagram canvas (BpmnCanvas, styles/bpmn-chrome.css).
// Related files: ux-shell (canvas, top clusters), ux-assistant, ux-notices.

for (const viewport of VIEWPORTS) {
  test.describe(`chrome at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    for (const withProperties of [false, true]) {
      const state = withProperties ? 'with properties panel' : 'without properties panel';

      test(`watermark stays fully visible, ${state}`, async ({ page }) => {
        await openApp(page);
        await generate(page);
        if (withProperties) await openProperties(page);
        const watermark = page.locator('.bjs-powered-by');
        await expect(watermark).toBeVisible();
        const box = (await watermark.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
        expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
        // Every corner and the centre hit the watermark itself, so nothing covers any part of it.
        const covered = await watermark.evaluate((el) => {
          const b = el.getBoundingClientRect();
          const points = [
            [b.left + 1, b.top + 1],
            [b.right - 1, b.top + 1],
            [b.left + 1, b.bottom - 1],
            [b.right - 1, b.bottom - 1],
            [b.left + b.width / 2, b.top + b.height / 2],
          ];
          return points.filter(([x, y]) => {
            const top = document.elementFromPoint(x, y);
            return !top || !(el === top || el.contains(top));
          }).length;
        });
        expect(covered, 'watermark points covered by another element').toBe(0);
        const rects = await measure(page);
        expect(overlaps(rects, ['watermark'], ['promptCard', 'assistant', 'rail', 'zoomToolbar', 'header'])).toEqual([]);
      });
    }

    test('the palette is a rounded pill with one entry size', async ({ page }) => {
      await openApp(page);
      await generate(page);
      const palette = await page.locator('.djs-palette').evaluate((el) => {
        const style = getComputedStyle(el);
        const entry = el.querySelector('.entry')!.getBoundingClientRect();
        return { radius: parseFloat(style.borderTopLeftRadius), entry: Math.round(entry.width) };
      });
      expect(palette.radius, 'palette radius').toBeGreaterThanOrEqual(12);
      expect(palette.entry, 'one entry size').toBe(40);
    });

    test('properties panel title is not covered by the header', async ({ page }) => {
      await openApp(page);
      await generate(page);
      await openProperties(page);
      await shot(page, 'props-title');
      const panel = page.locator('.bio-properties-panel').first();
      const heading = panel.locator('.bio-properties-panel-header').first();
      await expect(heading).toBeVisible();
      const title = (await heading.boundingBox())!;
      const header = (await page.locator('[data-testid="app-header"]').boundingBox())!;
      expect(hit({ x: title.x, y: title.y, w: title.width, h: title.height }, { x: header.x, y: header.y, w: header.width, h: header.height })).toBe(false);
      expect(await onTop(heading), 'panel heading is the top element at its centre').toBe(true);
    });

    test('opening the properties panel re-fits a diagram that would sit under the chrome', async ({ page }) => {
      await openApp(page);
      await generate(page);
      // Pan until part of the diagram lies under the chrome, so the panel change has to fit it again.
      await pushUnderChrome(page);
      expect(await shapesUnderChrome(page), 'the panned diagram is under the chrome before the panel opens').not.toEqual([]);
      await openProperties(page);
      expect(await shapesUnderChrome(page)).toEqual([]);
    });
  });
}

test.describe('properties panel keeps the zoom the user chose', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('nothing under the chrome: zoom and position stay when the panel opens and closes', async ({ page }) => {
    await openApp(page);
    await generate(page);
    // A smaller diagram, away from the chrome.
    for (let i = 0; i < 2; i++) await page.getByTitle('Zoom Out').click();
    const zoomLabel = page.getByTestId('zoom-toolbar').getByText(/^\d+%$/);
    const probe = page.locator('g.djs-shape[data-element-id]:not([data-element-id^="Participant"]):not([data-element-id^="Lane"]) .djs-visual').first();
    const read = async () => ({ zoom: await zoomLabel.innerText(), box: (await probe.boundingBox())! });
    const before = await read();
    expect(await shapesUnderChrome(page), 'precondition: nothing under the chrome').toEqual([]);

    await openProperties(page);
    expect(await shapesUnderChrome(page), 'nothing under the chrome with the panel open').toEqual([]);
    const opened = await read();
    expect(opened.zoom).toBe(before.zoom);
    expect(Math.abs(opened.box.x - before.box.x)).toBeLessThan(1);
    expect(Math.abs(opened.box.y - before.box.y)).toBeLessThan(1);

    await page.getByRole('button', { name: 'Hide Properties Panel' }).click();
    await page.waitForTimeout(700);
    const closed = await read();
    expect(closed.zoom).toBe(before.zoom);
    expect(Math.abs(closed.box.x - before.box.x)).toBeLessThan(1);
  });
});
