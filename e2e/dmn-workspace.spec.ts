import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { importCoverage, openApp } from './helpers';
import { viewportTag } from './ux-helpers';
import { storedEval } from './storage';

// The Decisions workspace on its own: a first table from an empty diagram, an edited cell that survives a reload, a
// .dmn export that reads back, a DMN 1.1 import, the bpmn.io watermark that must stay fully visible, and the process
// canvas that is the same after a visit. dmn-js and the app's cards share the screen, so the watermark test measures
// what the browser really shows at the point.
// Run with `E2E_PORT=5293 MOCK_LLM_PORT=4493 bunx playwright test e2e/dmn-workspace.spec.ts`.

const DMN_11 = path.resolve('src/lib/fixtures/camunda/dmn/dinner-decisions.dmn');
const DMN_FULL = path.resolve('src/lib/fixtures/dmn/full.dmn');

const stored = (page: Page) =>
  storedEval(page, (store) => {
    const key = Object.keys(store).find((k) => k.startsWith('bpmn-studio.dmn.v1'));
    return key ? (JSON.parse((store[key] ?? null) as string).xml as string) : '';
  });

const workspace = (page: Page) => page.getByTestId('dmn-workspace');

async function openDecisions(page: Page) {
  await page.getByTestId('decisions-button').click();
  await expect(workspace(page)).toBeVisible();
}

/** An empty diagram, a first decision table, the table view showing. */
async function newTable(page: Page) {
  await openApp(page);
  await openDecisions(page);
  await page.getByTestId('dmn-empty-new').click();
  await expect(page.locator('td.output-cell').first()).toBeVisible();
}

async function typeInOutput(page: Page, text: string) {
  await page.locator('td.output-cell').first().click();
  await page.keyboard.type(text);
  // Leaving the cell commits it; the editor saves after a short pause.
  await page.getByTestId('dmn-info').click();
}

test('a first decision table is made from the empty state, an edited cell is kept, and a reload brings it back', async ({ page }) => {
  await openApp(page);
  await openDecisions(page);
  await expect(page.getByTestId('dmn-empty')).toBeVisible();
  expect(await stored(page)).toBe('');

  await page.getByTestId('dmn-empty-new').click();
  await expect(page.locator('td.output-cell').first()).toBeVisible();
  await expect(page.getByTestId('dmn-info')).toContainText('Decision 1');
  // The top bar is hidden while the workspace is open.
  await expect(page.getByTestId('decisions-count')).toBeHidden();

  await typeInOutput(page, '"approved"');
  await expect.poll(async () => (await stored(page)).includes('approved')).toBe(true);

  await page.reload();
  await expect(page.getByTestId('decisions-count')).toHaveText('1');
  await openDecisions(page);
  // The workspace opens on the requirements diagram or the table; either way the table is one click away.
  if (await page.getByTestId('dmn-view-decision').isEnabled()) await page.getByTestId('dmn-view-decision').click();
  await expect(page.locator('td.output-cell').first()).toContainText('"approved"');
});

test('the exported .dmn reads back as the same decisions', async ({ page, browser }) => {
  await newTable(page);
  await typeInOutput(page, '"approved"');
  await expect.poll(async () => (await stored(page)).includes('approved')).toBe(true);

  const download = page.waitForEvent('download');
  await page.getByTestId('dmn-export').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.dmn$/);
  const xml = await readFile((await file.path()) as string, 'utf8');

  // Well-formed, DMN 1.3, the edited cell and the decision name inside.
  const problem = await page.evaluate((text) => {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    return doc.querySelector('parsererror')?.textContent ?? null;
  }, xml);
  expect(problem).toBeNull();
  expect(xml).toContain('https://www.omg.org/spec/DMN/20191111/MODEL/');
  expect(xml).toContain('name="Decision 1"');
  expect(xml).toContain('approved');

  // And the app reads its own file: a second, empty diagram imports it and shows the decision.
  // (The download has no extension on disk: give the file its name back, as the user's file has.)
  const other = await (await browser.newContext()).newPage();
  await openApp(other);
  await other.setInputFiles('input[type=file]', { name: file.suggestedFilename(), mimeType: 'application/xml', buffer: Buffer.from(xml) });
  await expect(other.getByTestId('dmn-notice')).toContainText('1 decision imported');
  await other.getByTestId('dmn-view-decision').click();
  await expect(other.locator('td.output-cell').first()).toContainText('"approved"');
  await other.context().close();
});

test('a DMN 1.1 file is converted to 1.3 on import and opens', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', DMN_11);

  await expect(workspace(page)).toBeVisible();
  await expect(page.getByTestId('dmn-notice')).toContainText('converted to DMN 1.3');
  await expect(page.getByTestId('dmn-host')).toHaveAttribute('data-status', 'ready');
  const xml = await stored(page);
  expect(xml).toContain('https://www.omg.org/spec/DMN/20191111/MODEL/');
  expect(xml).not.toContain('http://www.omg.org/spec/DMN/20151101/dmn.xsd');
  expect(xml).toContain('name="Beverages"');

  // The decisions open: the table of the first decision shows rules.
  await page.getByTestId('dmn-view-decision').click();
  await expect(page.locator('td.rule-index').first()).toBeVisible();
  await expect(page.getByTestId('decisions-count')).toBeHidden(); // the top bar is hidden while the workspace is open
  await page.getByTestId('dmn-back').click();
  await expect(page.getByTestId('decisions-count')).toHaveText(/^[2-9]$/);
});

test('Escape closes the workspace and the top bar comes back; a cell keeps its own Escape', async ({ page }) => {
  await newTable(page);
  // Escape inside a cell belongs to the editor.
  await page.locator('td.output-cell').first().click();
  await page.keyboard.press('Escape');
  await expect(workspace(page)).toBeVisible();

  await page.getByTestId('dmn-info').click();
  await page.keyboard.press('Escape');
  await expect(workspace(page)).toBeHidden();
  await expect(page.getByTestId('decisions-button')).toBeVisible();
  await expect(page.getByTestId('decisions-count')).toHaveText('1');
});

// The bpmn.io watermark must stay fully visible (license). The dmn-js one lives in the card; the process canvas has
// its own behind the workspace. Every sample point of the card's watermark must hit the watermark itself.
for (const viewport of [
  { width: 1280, height: 900 },
  { width: 800, height: 700 },
]) {
  for (const view of ['drd', 'decision'] as const) {
    test(`the watermark is fully visible in the ${view === 'drd' ? 'DRD' : 'table'} view at ${viewport.width}x${viewport.height}`, {
      tag: viewportTag(viewport),
    }, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openApp(page);
      await page.setInputFiles('input[type=file]', DMN_FULL);
      await expect(page.getByTestId('dmn-host')).toHaveAttribute('data-status', 'ready');
      // Below 1024px the Assistant is a drawer over a scrim and it starts open on an empty diagram: the user closes it.
      const scrim = page.getByTestId('assistant-scrim');
      if (await scrim.isVisible()) {
        await scrim.click({ position: { x: viewport.width - 5, y: viewport.height - 5 } });
        await expect(scrim).toHaveCount(0);
      }
      await expect(workspace(page)).toBeVisible();
      await page.getByTestId(`dmn-view-${view}`).click();
      await expect(page.getByTestId(`dmn-view-${view}`)).toHaveAttribute('aria-pressed', 'true');
      if (view === 'decision') await expect(page.locator('td.output-cell').first()).toBeVisible();
      else await expect(page.getByTestId('dmn-card').locator('.djs-element').first()).toBeVisible();

      const result = await page.evaluate(() => {
        const link = document.querySelector<HTMLElement>('[data-testid="dmn-card"] .bjs-powered-by');
        if (!link) return { found: false } as const;
        const rect = link.getBoundingClientRect();
        const inset = 2;
        const points = [
          [rect.left + rect.width / 2, rect.top + rect.height / 2],
          [rect.left + inset, rect.top + inset],
          [rect.right - inset, rect.top + inset],
          [rect.left + inset, rect.bottom - inset],
          [rect.right - inset, rect.bottom - inset],
        ];
        const misses = points
          .map(([x, y]) => {
            const hit = document.elementFromPoint(x, y);
            return hit && (hit === link || link.contains(hit)) ? null : `${Math.round(x)},${Math.round(y)} -> ${hit?.tagName}.${hit?.className}`;
          })
          .filter(Boolean);
        const inView = rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight;
        return { found: true, size: [rect.width, rect.height], inView, misses } as const;
      });
      expect(result.found).toBe(true);
      if (!result.found) return;
      expect(result.size[0]).toBeGreaterThan(20);
      expect(result.inView).toBe(true);
      expect(result.misses).toEqual([]);
      // The link is not hidden by a style: it is the real bpmn.io link and shows.
      const link = page.locator('[data-testid="dmn-card"] .bjs-powered-by');
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href', 'http://bpmn.io');
    });
  }
}

test('the process canvas is the same after a visit to Decisions', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  const snapshot = () =>
    storedEval(page, (store) => {
      const boxes: Record<string, string> = {};
      for (const el of document.querySelectorAll<SVGGElement>('.canvas-area .djs-element[data-element-id]')) {
        const r = el.getBoundingClientRect();
        boxes[el.getAttribute('data-element-id') as string] = [r.x, r.y, r.width, r.height].map((n) => n.toFixed(1)).join(',');
      }
      return {
        boxes,
        viewport: document.querySelector('.canvas-area .djs-container svg > .viewport')?.getAttribute('transform') ?? null,
        graph: (store['bpmn-studio.richGraph.v2'] ?? null),
        draft: (store['bpmn-studio.canvasDraft.v1'] ?? null),
        watermarks: document.querySelectorAll('.canvas-area .bjs-powered-by').length,
      };
    });
  const before = await snapshot();
  expect(Object.keys(before.boxes).length).toBeGreaterThan(5);

  await openDecisions(page);
  await page.getByTestId('dmn-empty-new').click();
  await expect(page.locator('td.output-cell').first()).toBeVisible();
  await page.getByTestId('dmn-view-drd').click();
  await expect(page.getByTestId('dmn-card').locator('.djs-element').first()).toBeVisible();
  await page.getByTestId('dmn-view-decision').click();
  await page.getByTestId('dmn-back').click();
  await expect(workspace(page)).toBeHidden();
  await expect(page.locator('.djs-element[data-element-id="manual"]').first()).toBeVisible();

  // The canvas refits to its size on the way back; give it that moment, then everything is where it was.
  await expect.poll(async () => (await snapshot()).boxes).toEqual(before.boxes);
  const after = await snapshot();
  expect(after.viewport).toBe(before.viewport);
  expect(after.graph).toBe(before.graph);
  expect(after.draft).toBe(before.draft);
  // Still one watermark for the process canvas: the workspace added none to it and removed none.
  expect(after.watermarks).toBe(before.watermarks);
});
