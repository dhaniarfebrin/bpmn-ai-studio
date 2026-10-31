import { test, expect, type Page } from '@playwright/test';
import { openApp } from './helpers';

const STEPS = 18;

// A start event, 18 tasks in a row and an end event: far wider than the canvas.
const longProcessXml = () => {
  const ids = ['s', ...Array.from({ length: STEPS }, (_, i) => `t${i}`), 'e'];
  const nodes = ids.map((id) =>
    id === 's'
      ? '<bpmn:startEvent id="s" name="Start" />'
      : id === 'e'
        ? '<bpmn:endEvent id="e" name="Done" />'
        : `<bpmn:task id="${id}" name="Step ${id.slice(1)}" />`,
  );
  const flows = ids.slice(1).map((to, i) => `<bpmn:sequenceFlow id="f${i}" sourceRef="${ids[i]}" targetRef="${to}" />`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Defs">
  <bpmn:process id="P" isExecutable="false">${nodes.join('')}${flows.join('')}</bpmn:process>
</bpmn:definitions>`;
};

const zoomPercent = async (page: Page) => {
  const text = await page.getByText(/^\d+%$/).first().innerText();
  return Number(text.replace('%', ''));
};

test('a long process opens at a readable zoom anchored at its start; Fit still shows everything', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', {
    name: 'long.bpmn',
    mimeType: 'text/xml',
    buffer: Buffer.from(longProcessXml()),
  });
  await expect(page.locator('g.djs-shape[data-element-id="s"]').first()).toBeVisible();
  await expect(page.locator('g.djs-shape[data-element-id="t0"]').first()).toBeVisible();

  await expect.poll(() => zoomPercent(page)).toBe(60);
  // The start of the process is on screen, clear of the palette on the left. The Assistant sheet is a column
  // beside the canvas, so positions are measured from the canvas's own left edge.
  const canvas = (await page.locator('.canvas-area').boundingBox())!;
  const palette = (await page.locator('.djs-palette').boundingBox())!;
  const start = await page.locator('g.djs-shape[data-element-id="s"]').first().boundingBox();
  expect(start).not.toBeNull();
  expect(start!.x).toBeGreaterThanOrEqual(palette.x + palette.width);
  expect(start!.x - canvas.x).toBeGreaterThanOrEqual(80);
  expect(start!.x - canvas.x).toBeLessThan(400);
  // The end is off screen: the whole process does not fit at a readable size.
  const end = await page.locator('g.djs-shape[data-element-id="e"]').first().boundingBox();
  expect(end!.x).toBeGreaterThan(1280);

  await page.getByTitle('Fit to Screen').click();
  await expect.poll(() => zoomPercent(page)).toBeLessThan(60);
  const endAfterFit = await page.locator('g.djs-shape[data-element-id="e"]').first().boundingBox();
  expect(endAfterFit!.x + endAfterFit!.width).toBeLessThanOrEqual(1280);
});
