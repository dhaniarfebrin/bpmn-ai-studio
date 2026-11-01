import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { importCoverage, openApp } from './helpers';
import { VIEWPORTS, viewportTag, generate, hit, measure, onTop, openProperties, overlaps, pushUnderChrome, shapesUnderChrome, shot } from './ux-helpers';

// The chrome over the bpmn-js canvas: palette pill, view pill, watermark, properties card and its re-fit.
// Owned by the diagram canvas (BpmnCanvas, styles/bpmn-chrome.css).
// Related files: ux-shell (canvas, top clusters), ux-assistant, ux-notices.

// A Camunda 8 service task with no job type: the import gives it a placeholder.
const NO_JOB_TYPE = path.resolve('e2e/fixtures/service-task-no-jobtype.bpmn');
// A flow that goes down and then right, labelled near its start, far from the middle of the flow.
const FLOW_LABEL_FAR = path.resolve('e2e/fixtures/flow-label-far.bpmn');

for (const viewport of VIEWPORTS) {
  test.describe(`chrome at ${viewport.width}x${viewport.height}`, { tag: viewportTag(viewport) }, () => {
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

    test('the palette is a rounded pill with one entry size, vertically centred', async ({ page }) => {
      await openApp(page);
      await generate(page);
      const palette = await page.locator('.djs-palette').evaluate((el) => {
        const style = getComputedStyle(el);
        const entry = el.querySelector('.entry')!.getBoundingClientRect();
        const box = el.getBoundingClientRect();
        return { radius: parseFloat(style.borderTopLeftRadius), entry: [Math.round(entry.width), Math.round(entry.height)], centre: box.y + box.height / 2 };
      });
      expect(palette.radius, 'palette radius').toBeGreaterThanOrEqual(16);
      expect(palette.entry, 'one entry size').toEqual([38, 36]);
      expect(Math.abs(palette.centre - viewport.height / 2), 'palette centred on the canvas').toBeLessThanOrEqual(2);
      // The mapped entries draw the mockup's outline icon (a mask over the entry colour), not the bpmn-font glyph.
      const masked = await page.locator('.djs-palette .entry').evaluateAll((entries) =>
        entries.filter((el) => getComputedStyle(el, '::before').maskImage.startsWith('url(')).length,
      );
      expect(masked, 'palette entries with an outline icon').toBe(14);
    });

    test('the view pill and the watermark follow the mockup', async ({ page }) => {
      await openApp(page);
      await generate(page);
      const pill = (await page.getByTestId('zoom-toolbar').boundingBox())!;
      expect(pill.height, 'pill height').toBe(40);
      expect(Math.round(viewport.height - (pill.y + pill.height)), 'pill 12px above the bottom edge').toBe(12);
      const buttons = await page.getByTestId('zoom-toolbar').locator('button').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().width)));
      expect(buttons, 'four 32px buttons').toEqual([32, 32, 32, 32]);
      const watermark = (await page.locator('.bjs-powered-by').boundingBox())!;
      expect(Math.abs(watermark.y + watermark.height / 2 - (pill.y + pill.height / 2)), 'watermark on the pill baseline').toBeLessThanOrEqual(8);
      expect(watermark.x, 'watermark right of the pill').toBeGreaterThanOrEqual(pill.x + pill.width);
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

test.describe('properties card, selection ring, context pad and popup menu', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  // Click the lower part of a task of the coverage diagram, so it is selected.
  const select = async (page: Page, id: string) => {
    const box = (await page.locator(`g.djs-shape[data-element-id="${id}"] .djs-visual`).first().boundingBox())!;
    // Left of centre: an attached boundary event sits at the bottom middle of some tasks.
    await page.mouse.click(box.x + 10, box.y + box.height / 2);
    await expect(page.locator(`g.djs-shape[data-element-id="${id}"]`)).toHaveClass(/selected/);
  };

  test('the card header shows the selected element and a close button hides the card', async ({ page }) => {
    await openApp(page);
    await importCoverage(page);
    await openProperties(page);
    await select(page, 'send');
    const card = page.getByTestId('properties-panel');
    const header = card.locator('.bio-properties-panel-header');
    await expect(header.locator('.bio-properties-panel-header-label')).toHaveText('Send notice');
    await expect(header.locator('.bio-properties-panel-header-type')).toHaveText('Send Task');
    const tile = (await header.locator('.bio-properties-panel-header-icon').boundingBox())!;
    expect([Math.round(tile.width), Math.round(tile.height)], 'icon tile').toEqual([36, 36]);
    const geometry = await card.evaluate((el) => ({ radius: parseFloat(getComputedStyle(el).borderTopLeftRadius), width: el.getBoundingClientRect().width }));
    expect(geometry.radius, 'card radius').toBe(20);
    expect(geometry.width, 'card width at 1440').toBe(340);
    // The close button is in the header's right edge and does what the top bar toggle does.
    const close = card.getByRole('button', { name: 'Close properties' });
    const closeBox = (await close.boundingBox())!;
    const cardBox = (await card.boundingBox())!;
    expect(Math.round(cardBox.x + cardBox.width - (closeBox.x + closeBox.width)), 'close button 10px inside the 1px border').toBe(11);
    expect(await onTop(close), 'close button is the top element').toBe(true);
    await close.click();
    await expect(page.getByRole('button', { name: 'Show Properties Panel' })).toBeVisible();
    await expect(card).toBeHidden();
  });

  test('groups and fields use the card skin; General starts open', async ({ page }) => {
    await openApp(page);
    await importCoverage(page);
    await openProperties(page);
    await select(page, 'send');
    const skin = await page.locator('.props-card').evaluate((card) => {
      const groups = [...card.querySelectorAll('.bio-properties-panel-group-header')] as HTMLElement[];
      const folded = groups.find((header) => !header.classList.contains('open'))!;
      const title = folded.querySelector('.bio-properties-panel-group-header-title') as HTMLElement;
      return {
        firstOpen: groups[0].classList.contains('open'),
        rowHeight: Math.round(folded.getBoundingClientRect().height),
        titleSize: getComputedStyle(title).fontSize,
      };
    });
    expect(skin.firstOpen, 'General is open without a click').toBe(true);
    expect(skin.rowHeight, 'collapsed group row').toBe(48);
    expect(skin.titleSize).toBe('13.5px');
    // Its inputs are 36px tall on --surface-2 with a 10px radius.
    const input = page.locator('.props-card .bio-properties-panel-input').first();
    await expect(input).toBeVisible();
    const style = await input.evaluate((el) => ({ height: Math.round(el.getBoundingClientRect().height), radius: getComputedStyle(el).borderTopLeftRadius, bg: getComputedStyle(el).backgroundColor }));
    expect(style.height, 'input height').toBe(36);
    expect(style.radius).toBe('10px');
    expect(style.bg).toBe('rgb(245, 246, 248)');
    await input.focus();
    expect(await input.evaluate((el) => getComputedStyle(el).boxShadow), 'focus ring').toContain('rgba(99, 102, 241, 0.2)');
  });

  test('a field that holds a placeholder is amber with a chip on its group, until it is replaced', async ({ page }) => {
    await openApp(page);
    await page.setInputFiles('input[type=file]', NO_JOB_TYPE);
    await expect(page.locator('.djs-element').first()).toBeVisible();
    await openProperties(page);
    await select(page, 'Post');
    const card = page.getByTestId('properties-panel');
    const group = card.locator('[data-group-id="group-taskDefinition"]');
    await expect(group.locator('.bio-properties-panel-group-header'), 'Task definition starts open').toHaveClass(/open/);
    const entry = group.locator('[data-entry-id="taskDefinitionType"]');
    await expect(entry).toHaveAttribute('data-placeholder', 'true');
    const input = entry.locator('.cm-content, input').first();
    const colours = await entry.locator('.bio-properties-panel-input, .bio-properties-panel-feel-editor-container').first().evaluate((el) => {
      const style = getComputedStyle(el);
      return { bg: style.backgroundColor, border: style.borderTopColor };
    });
    expect(colours, 'amber field').toEqual({ bg: 'rgb(255, 246, 229)', border: 'rgb(245, 208, 138)' });
    const chip = await group.locator('.bio-properties-panel-group-header').evaluate((el) => {
      const style = getComputedStyle(el, '::after');
      return { text: style.content, bg: style.backgroundColor, height: style.height };
    });
    expect(chip).toEqual({ text: '"placeholder"', bg: 'rgb(255, 246, 229)', height: '22px' });
    // The id field and the other groups are not marked.
    await expect(card.locator('[data-entry-id="name"]')).not.toHaveAttribute('data-placeholder', 'true');
    // Typing a real job type clears the marks.
    await input.click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('post-update');
    await expect(entry).not.toHaveAttribute('data-placeholder', 'true');
    await expect(group.locator('.bio-properties-panel-group-header')).not.toHaveAttribute('data-placeholder-label', /.+/);
  });

  test('the selection ring is a 2px indigo round rectangle', async ({ page }) => {
    await openApp(page);
    await importCoverage(page);
    await select(page, 'manual');
    const ring = await page.locator('g.djs-shape[data-element-id="manual"] .djs-outline').evaluate((el) => {
      const style = getComputedStyle(el);
      return { stroke: style.stroke, width: style.strokeWidth, rx: style.rx, visibility: style.visibility };
    });
    expect(ring).toEqual({ stroke: 'rgb(99, 102, 241)', width: '2px', rx: '14px', visibility: 'visible' });
    // The ring sits 9 diagram units off the step (the design), not bpmn-js's 5, on every side.
    const offsets = await page.evaluate(() => {
      const gfx = document.querySelector('g.djs-shape[data-element-id="manual"]')!;
      const rect = gfx.querySelector('.djs-outline')!;
      const visual = gfx.querySelector('.djs-visual > rect')!;
      const num = (el: Element, name: string) => Number(el.getAttribute(name));
      return {
        left: num(visual, 'x') - num(rect, 'x'),
        top: num(visual, 'y') - num(rect, 'y'),
        right: num(rect, 'x') + num(rect, 'width') - (num(visual, 'x') + num(visual, 'width')),
        bottom: num(rect, 'y') + num(rect, 'height') - (num(visual, 'y') + num(visual, 'height')),
      };
    });
    expect(offsets).toEqual({ left: 9, top: 9, right: 9, bottom: 9 });
  });

  test('a selected flow draws no line from its label across the canvas, a selected label still links to its flow', async ({ page }) => {
    await openApp(page);
    await page.setInputFiles('input[type=file]', FLOW_LABEL_FAR);
    const flow = page.locator('g.djs-connection[data-element-id="f_fast"]');
    await expect(flow).toBeVisible();
    // A point on the first segment of the flow, in screen coordinates.
    const point = await flow.locator('.djs-hit').evaluate((el) => {
      const path = el as unknown as SVGGeometryElement;
      const at = path.getPointAtLength(path.getTotalLength() * 0.2);
      const m = (path as unknown as SVGGraphicsElement).getScreenCTM()!;
      return { x: at.x * m.a + m.e, y: at.y * m.d + m.f };
    });
    await page.mouse.click(point.x, point.y);
    await expect(flow).toHaveClass(/selected/);
    // The flow's own selection is the bendpoints; its outline is not drawn, and no dashed line is.
    expect(await flow.locator('.djs-outline').evaluate((el) => getComputedStyle(el).display)).toBe('none');
    const dashed = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('.djs-container svg *')]
          .filter((el) => {
            const style = getComputedStyle(el);
            return style.strokeDasharray !== 'none' && style.display !== 'none' && style.visibility !== 'hidden' && !el.closest('.djs-outline');
          })
          .map((el) => el.getAttribute('class')),
      );
    expect(await dashed(), 'dashed lines drawn with the flow selected').toEqual([]);

    // The label of the flow, selected alone, keeps its link to the flow.
    const label = (await page.locator('g.djs-shape[data-element-id="f_fast_label"]').boundingBox())!;
    await page.mouse.click(label.x + label.width / 2, label.y + label.height / 2);
    await expect(page.locator('g.djs-shape[data-element-id="f_fast_label"]')).toHaveClass(/selected/);
    expect(await dashed()).toEqual(['bjs-label-link']);
  });

  test('the context pad is a pill of 28px entries, and the pad and its popup menu are not hidden under a card', async ({ page }) => {
    await openApp(page);
    await importCoverage(page);
    await openProperties(page);
    await select(page, 'send');
    const pad = page.locator('.djs-context-pad.open');
    await expect(pad).toBeVisible();
    const entries = pad.locator('.entry');
    const count = await entries.count();
    expect(count).toBeGreaterThan(3);
    const group = await pad.locator('.group').first().evaluate((el) => ({ radius: getComputedStyle(el).borderTopLeftRadius, shadow: getComputedStyle(el).boxShadow !== 'none' }));
    expect(group).toEqual({ radius: '11px', shadow: true });
    for (let i = 0; i < count; i++) {
      const entry = entries.nth(i);
      const box = (await entry.boundingBox())!;
      expect([Math.round(box.width), Math.round(box.height)], 'pad entry size').toEqual([28, 28]);
      expect(await onTop(entry), `pad entry ${i} is not covered`).toBe(true);
    }
    await pad.locator('[data-action="replace"]').click();
    const popup = page.locator('.djs-popup');
    await expect(popup).toBeVisible();
    expect(parseFloat(await popup.evaluate((el) => getComputedStyle(el).borderTopLeftRadius)), 'popup radius').toBe(14);
    const items = popup.locator('.entry');
    expect(await items.count()).toBeGreaterThan(3);
    expect(await onTop(items.first()), 'first popup item is not covered').toBe(true);
    // The whole popup is in the viewport and is the top element at its centre (cards z 20, popup z 200).
    const box = (await popup.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(900);
    expect(await onTop(popup), 'popup is the top element at its centre').toBe(true);
  });

  test('the context pad of a step at the Properties card edge draws above the card', async ({ page }) => {
    await openApp(page);
    await importCoverage(page);
    await openProperties(page);
    await select(page, 'send');
    const card = (await page.getByTestId('properties-panel').boundingBox())!;
    // Pan the diagram right until the selected step's right edge is close to the card, so its pad reaches over it.
    await page.mouse.move(500, 300);
    for (let i = 0; i < 60; i++) {
      const shape = (await page.locator('g.djs-shape[data-element-id="send"] .djs-visual').first().boundingBox())!;
      if (shape.x + shape.width >= card.x - 30) break;
      await page.mouse.wheel(-60, 0);
      await page.waitForTimeout(40);
    }
    const pad = page.locator('.djs-context-pad.open');
    await expect(pad).toBeVisible();
    const padBox = (await pad.boundingBox())!;
    expect(padBox.x + padBox.width, 'precondition: the pad reaches over the card').toBeGreaterThan(card.x + 10);
    const entries = pad.locator('.entry');
    for (let i = 0; i < (await entries.count()); i++) {
      expect(await onTop(entries.nth(i)), `pad entry ${i} is drawn above the card`).toBe(true);
    }
  });

  test('the context pad of a selected step does not draw over a dialog', async ({ page }) => {
    await openApp(page);
    await importCoverage(page);
    await select(page, 'send');
    const entry = page.locator('.djs-context-pad.open .entry').first();
    await expect(entry).toBeVisible();
    const at = (await entry.boundingBox())!;
    await page.getByRole('button', { name: 'Open diagrams' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    const underPad = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('.djs-context-pad'), {
      x: at.x + at.width / 2,
      y: at.y + at.height / 2,
    });
    expect(underPad, 'the dialog (or its overlay) is on top at the pad').toBe(false);
  });
});
