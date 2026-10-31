import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { MOCK_BASE_URL, chatLength, importCoverage, openApp, send, submit, waitAssistant } from './helpers';

// Regression for the layout audit: chrome must never cover other chrome. Every check measures
// real geometry (getBoundingClientRect / elementFromPoint), so a restyled panel that overlaps fails.
// Layout under test: [Assistant sheet or 48px rail | canvas | properties panel]. The composer is docked at the
// bottom of the sheet. Below 1280px only one of the two sheets is open; below 1024px the sheet is a drawer.

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 900 },
  { width: 1200, height: 1027 },
  { width: 1024, height: 768 },
];

const C8_PLACEHOLDERS = path.resolve('src/lib/fixtures/camunda/c8/multi-instance.bpmn');
const C7_NOT_KEPT = path.resolve('e2e/fixtures/camunda/camunda-7-import-not-kept.bpmn');

// Set UX_SHOT_DIR to also write a screenshot of each checked state.
const SHOT_DIR = process.env.UX_SHOT_DIR;
async function shot(page: Page, name: string) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const { width, height } = page.viewportSize()!;
  await page.screenshot({ path: path.join(SHOT_DIR, `fix-layout-${name}_${width}x${height}.png`) });
}

type Rect = { x: number; y: number; w: number; h: number };
type Rect2 = { x: number; y: number; width: number; height: number };
type Named = Record<string, Rect>;

const SELECTORS = {
  palette: '.djs-palette',
  watermark: '.bjs-powered-by',
  zoomToolbar: 'xpath=//button[@title="Zoom In"]/..',
  header: '[data-testid="app-header"]',
  promptCard: '[data-testid="prompt-card"]',
  assistant: '[data-testid="assistant-panel"]',
  rail: '[data-testid="assistant-rail"]',
  canvas: '.canvas-area',
  properties: '.bio-properties-panel',
  blockedAlert: '[data-testid="engine-target-blocked"]',
  placeholderSummary: '[data-testid="placeholder-summary"]',
  importBanner: '[data-testid="import-banner"]',
  toast: '[data-testid="completion-toast"]',
  backupReminder: '[data-testid="backup-reminder"]',
  issuesBanner: '[data-testid="issues-banner"]',
} as const;

// Toasts scroll inside their stack; the issues card (import and placeholder sections) does not.
const TOASTS = ['blockedAlert', 'toast', 'backupReminder'];
const NOTICES = [...TOASTS, 'issuesBanner'];
// What a notice may never cover: the canvas chrome and the chat.
const FIXED_CHROME = ['palette', 'watermark', 'zoomToolbar', 'header', 'promptCard', 'assistant', 'rail'];

const hit = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

// Visible rectangles. A notice scrolled out of the (scrolling) notice stack is clipped to it; one
// clipped away entirely has nothing on screen to overlap, so it is left out.
async function measure(page: Page): Promise<Named> {
  const out: Named = {};
  const stack = await page.getByTestId('notice-stack').boundingBox();
  for (const [name, selector] of Object.entries(SELECTORS)) {
    const target = page.locator(selector).first();
    if ((await target.count()) === 0 || !(await target.isVisible())) continue;
    const box = await target.boundingBox();
    if (!box || box.width <= 0 || box.height <= 0) continue;
    let rect = { x: box.x, y: box.y, w: box.width, h: box.height };
    if (TOASTS.includes(name) && stack) {
      const x = Math.max(rect.x, stack.x);
      const y = Math.max(rect.y, stack.y);
      const right = Math.min(rect.x + rect.w, stack.x + stack.width);
      const bottom = Math.min(rect.y + rect.h, stack.y + stack.height);
      if (right <= x || bottom <= y) continue;
      rect = { x, y, w: right - x, h: bottom - y };
    }
    out[name] = rect;
  }
  return out;
}

// Pairs among `names` (or between `names` and `others`) that overlap.
function overlaps(rects: Named, names: string[], others: string[] = names): string[] {
  const found = new Set<string>();
  for (const a of names)
    for (const b of others) {
      if (a === b || !rects[a] || !rects[b]) continue;
      if (hit(rects[a], rects[b])) found.add([a, b].sort().join(' x '));
    }
  return [...found];
}

// The element on top at the centre of `target` must be the target itself or inside it.
async function onTop(target: Locator): Promise<boolean> {
  return target.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return !!top && (el === top || el.contains(top));
  });
}

async function openProperties(page: Page) {
  await page.getByRole('button', { name: 'Show Properties Panel' }).click();
  // The panel slides for 300ms, then the diagram is fitted again.
  await expect(page.locator('.bio-properties-panel').first()).toBeVisible();
  await page.waitForTimeout(700);
}

// The composer footer must hold all its controls inside its own box.
async function footerFits(page: Page) {
  return page.getByTestId('composer-footer').evaluate((footer) => {
    const box = footer.getBoundingClientRect();
    const outside = [...footer.querySelectorAll('button, select')].filter((el) => {
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && (rect.left < box.left - 0.5 || rect.right > box.right + 0.5);
    }).length;
    return { overflow: footer.scrollWidth - footer.clientWidth, outside };
  });
}

async function generate(page: Page) {
  await submit(page, 'Create a simple approval process');
  await expect(page.getByRole('button', { name: 'Collapse panel' })).toBeVisible();
  await expect(page.locator('.djs-element').first()).toBeVisible();
}

// Diagram shapes (pools and lanes aside) whose box overlaps a piece of chrome.
async function shapesUnderChrome(page: Page): Promise<string[]> {
  const rects = await measure(page);
  const shapes = await page.evaluate(() =>
    [...document.querySelectorAll('g.djs-shape')]
      .map((el) => {
        const box = el.querySelector('.djs-visual')?.getBoundingClientRect();
        return { id: el.getAttribute('data-element-id') ?? '', x: box?.x ?? 0, y: box?.y ?? 0, w: box?.width ?? 0, h: box?.height ?? 0 };
      })
      .filter((shape) => shape.w > 0 && !/^(Participant|pool_|Pool_|Lane|lane_)/.test(shape.id)),
  );
  expect(shapes.length).toBeGreaterThan(0);
  const under: string[] = [];
  for (const shape of shapes)
    for (const name of ['zoomToolbar', 'palette', 'header']) {
      if (rects[name] && hit(shape, rects[name])) under.push(`${shape.id} under ${name}`);
    }
  return under;
}

for (const viewport of VIEWPORTS) {
  test.describe(`layout at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });
    const belowOneSheet = viewport.width < 1280;

    for (const withProperties of [false, true]) {
      const state = withProperties ? 'with properties panel' : 'without properties panel';

      // Below 1280px opening Properties minimizes the Assistant: that combination is its own test below.
      const sheetVisible = !(belowOneSheet && withProperties);

      if (sheetVisible) {
        test(`the sheet and the canvas sit side by side and cover nothing, ${state}`, async ({ page }) => {
          await openApp(page);
          await generate(page);
          if (withProperties) await openProperties(page);
          await shot(page, `sheet-${withProperties ? 'props' : 'plain'}`);

          const rects = await measure(page);
          for (const name of ['assistant', 'promptCard', 'canvas', 'palette', 'zoomToolbar', 'watermark', 'header']) {
            expect(rects[name], `${name} is visible`).toBeTruthy();
          }
          expect(overlaps(rects, ['assistant', 'canvas', 'header'])).toEqual([]);
          expect(overlaps(rects, ['assistant', 'palette', 'zoomToolbar', 'watermark', 'header'])).toEqual([]);
          expect(overlaps(rects, ['palette', 'zoomToolbar', 'watermark', 'header'])).toEqual([]);
          // The sheet is a full-height column under the top bar; the canvas is right of it.
          expect(Math.abs(rects.assistant.y - (rects.header.y + rects.header.h)), 'sheet starts under the top bar').toBeLessThanOrEqual(1);
          expect(Math.abs(rects.assistant.y + rects.assistant.h - viewport.height), 'sheet reaches the bottom').toBeLessThanOrEqual(1);
          expect(rects.canvas.x, 'canvas right of the sheet').toBeGreaterThanOrEqual(rects.assistant.x + rects.assistant.w - 1);
          expect(rects.palette.x, 'palette moved right with the canvas').toBeGreaterThan(rects.assistant.x + rects.assistant.w);
          // The composer lives inside the sheet, at its bottom, fully visible.
          expect(rects.promptCard.x).toBeGreaterThanOrEqual(rects.assistant.x - 1);
          expect(rects.promptCard.x + rects.promptCard.w).toBeLessThanOrEqual(rects.assistant.x + rects.assistant.w + 1);
          expect(rects.promptCard.y + rects.promptCard.h, 'composer at the bottom of the sheet').toBeLessThanOrEqual(rects.assistant.y + rects.assistant.h + 1);
          expect(rects.promptCard.y + rects.promptCard.h).toBeGreaterThanOrEqual(rects.assistant.y + rects.assistant.h - 24);
          // With both sheets open the canvas keeps a workable width (plan: about 620 at 1280).
          if (withProperties) expect(rects.canvas.w, 'canvas width with both sheets').toBeGreaterThanOrEqual(600);
          expect(rects.rail, 'rail is hidden while the sheet is open').toBeUndefined();

          await expect.poll(() => onTop(page.locator('textarea[placeholder^="Describe"]'))).toBe(true);
          await expect.poll(() => onTop(page.locator('.djs-palette .entry').first())).toBe(true);
          await expect.poll(() => onTop(page.locator('.djs-palette .entry').last())).toBe(true);
          await expect.poll(() => onTop(page.getByRole('button', { name: 'Collapse panel' }))).toBe(true);
        });

        test(`the composer keeps its place at the bottom of the sheet, ${state}`, async ({ page }) => {
          await openApp(page);
          if (withProperties) await openProperties(page);
          const card = page.getByTestId('prompt-card');
          const box = async () => (await card.boundingBox())!;
          const same = (a: Rect2, b: Rect2) => {
            for (const key of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(a[key] - b[key]), key).toBeLessThanOrEqual(1);
          };
          const before = await box();
          await expect(page.getByRole('button', { name: 'Collapse panel' })).toHaveCount(0); // forced open, nothing to minimize

          await generate(page);
          await shot(page, `composer-open-${withProperties ? 'props' : 'plain'}`);
          // Same box before the first message and after the conversation: it never jumps.
          same(await box(), before);

          // Minimize: the composer goes with the sheet, the rail takes over. Restore: the same box again.
          await page.getByRole('button', { name: 'Collapse panel' }).click();
          await expect(page.getByTestId('assistant-panel')).toBeHidden();
          await expect(card).toBeHidden();
          await shot(page, `composer-closed-${withProperties ? 'props' : 'plain'}`);
          await page.getByRole('button', { name: 'Expand assistant panel' }).click();
          await expect(card).toBeVisible();
          await page.waitForTimeout(300);
          same(await box(), before);
        });
      }

      if (sheetVisible) {
        test(`composer footer holds its controls, ${state}`, async ({ page }) => {
          await openApp(page);
          await importCoverage(page);
          await send(page, "Add a service task named 'Notify Legal' after 'Manual check' and connect it.");
          await expect(page.getByTestId('prompt-card').getByRole('button', { name: /^Undo last AI change/ })).toBeVisible();
          await expect(page.getByTestId('assistant-panel')).toBeVisible();
          if (withProperties) await openProperties(page);
          const fit = await footerFits(page);
          expect(fit.overflow, 'footer overflows its box').toBeLessThanOrEqual(0);
          expect(fit.outside, 'footer controls outside its box').toBe(0);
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

    test('both sheets open from 1280px, one at a time below', async ({ page }) => {
      await openApp(page);
      await generate(page);
      await openProperties(page);
      await shot(page, 'two-sheets');
      const rects = await measure(page);
      expect(rects.canvas).toBeTruthy();
      expect(rects.properties, 'properties panel is open').toBeTruthy();
      expect(overlaps(rects, ['canvas', 'properties', 'header'])).toEqual([]);
      if (belowOneSheet) {
        // Opening Properties minimized the Assistant: the rail is there, the sheet and its composer are not.
        await expect(page.getByTestId('assistant-panel')).toBeHidden();
        await expect(page.getByTestId('prompt-card')).toBeHidden();
        expect(rects.rail, 'rail is visible').toBeTruthy();
        expect(rects.assistant, 'sheet is hidden').toBeUndefined();
        expect(overlaps(rects, ['rail', 'canvas', 'properties', 'header'])).toEqual([]);
        expect(overlaps(rects, ['rail', 'palette', 'zoomToolbar', 'watermark'])).toEqual([]);
        expect(Math.abs(rects.rail.w - 48), 'rail is 48px wide').toBeLessThanOrEqual(1);
        // The other way round: opening the Assistant hides Properties.
        await page.getByRole('button', { name: 'Expand assistant panel' }).click();
        await expect(page.getByTestId('assistant-panel')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Show Properties Panel' })).toBeVisible();
      } else {
        await expect(page.getByTestId('assistant-panel')).toBeVisible();
        await expect(page.getByTestId('prompt-card')).toBeVisible();
        expect(rects.assistant, 'sheet stays open').toBeTruthy();
        expect(overlaps(rects, ['assistant', 'canvas', 'properties', 'header'])).toEqual([]);
        expect(rects.canvas.w, 'canvas width with both sheets').toBeGreaterThanOrEqual(600);
      }
    });

    test('minimizing leaves a 48px rail with Open and Ask AI, and gives the canvas the room back', async ({ page }) => {
      await openApp(page);
      await generate(page);
      const canvas = page.locator('.canvas-area');
      const before = (await canvas.boundingBox())!;
      const dockBefore = (await page.getByTestId('assistant-dock').boundingBox())!;

      await page.getByRole('button', { name: 'Collapse panel' }).click();
      await expect(page.getByTestId('assistant-panel')).toBeHidden();
      await expect(page.getByTestId('prompt-card')).toBeHidden();
      await page.waitForTimeout(400);
      await shot(page, 'minimized');
      const rects = await measure(page);
      expect(rects.rail, 'rail is visible').toBeTruthy();
      expect(Math.abs(rects.rail.w - 48)).toBeLessThanOrEqual(1);
      expect(Math.abs(rects.rail.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(rects.rail.y - (rects.header.y + rects.header.h))).toBeLessThanOrEqual(1);
      expect(Math.abs(rects.canvas.x - 48), 'canvas starts at the rail').toBeLessThanOrEqual(1);
      expect(Math.abs(rects.canvas.w - (before.width + dockBefore.width - 48)), 'canvas took the sheet width back').toBeLessThanOrEqual(2);
      expect(overlaps(rects, ['rail', 'canvas', 'header'])).toEqual([]);
      expect(overlaps(rects, ['rail', 'palette', 'zoomToolbar', 'watermark', 'header'])).toEqual([]);
      await expect(page.getByRole('button', { name: 'Expand assistant panel' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Ask AI' })).toBeVisible();
      await expect.poll(() => onTop(page.getByRole('button', { name: 'Ask AI' }))).toBe(true);

      // Ask AI opens the sheet and puts the cursor in the composer; the canvas gives the room up again.
      await page.getByRole('button', { name: 'Ask AI' }).click();
      await expect(page.getByTestId('assistant-panel')).toBeVisible();
      await expect(page.locator('textarea[placeholder^="Describe"]')).toBeFocused();
      await page.waitForTimeout(400);
      const after = (await canvas.boundingBox())!;
      expect(Math.abs(after.width - before.width)).toBeLessThanOrEqual(2);
    });

    test('Ctrl+K opens a minimized sheet and focuses the composer, Escape minimizes it again', async ({ page }) => {
      await openApp(page);
      await generate(page);
      await page.getByRole('button', { name: 'Collapse panel' }).click();
      await expect(page.getByTestId('assistant-panel')).toBeHidden();
      await page.getByTestId('zoom-toolbar').getByTitle('Fit to Screen').focus();
      await page.keyboard.press('Control+k');
      await expect(page.getByTestId('assistant-panel')).toBeVisible();
      await expect(page.locator('textarea[placeholder^="Describe"]')).toBeFocused();
      // Escape works from the composer too, and the focus moves to the rail's Open button.
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('assistant-panel')).toBeHidden();
      await expect(page.getByRole('button', { name: 'Expand assistant panel' })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('assistant-panel')).toBeVisible();
    });

    test('a reply that arrives while minimized shows a dot on the rail and a toast that opens the sheet', async ({ page }) => {
      await openApp(page);
      await importCoverage(page);
      await send(page, "mock-slow Add a service task named 'Notify Legal' after 'Manual check' and connect it.");
      await page.getByRole('button', { name: 'Collapse panel' }).click();
      await expect(page.getByTestId('assistant-panel')).toBeHidden();
      const toast = page.getByTestId('completion-toast');
      await expect(toast).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId('assistant-unread')).toBeVisible();
      await shot(page, 'minimized-reply');
      await toast.getByRole('button', { name: 'View in Assistant' }).click();
      await expect(page.getByTestId('assistant-panel')).toBeVisible();
      await expect(page.getByTestId('assistant-unread')).toHaveCount(0);
      await expect(toast).toHaveCount(0);
    });

    test('minimizing the sheet re-fits a diagram that would sit under the chrome', async ({ page }) => {
      await openApp(page);
      await generate(page);
      for (let i = 0; i < 15 && (await shapesUnderChrome(page)).length === 0; i++) {
        await page.getByTitle('Zoom In').click();
      }
      expect(await shapesUnderChrome(page), 'the zoomed diagram is under the chrome before the sheet changes').not.toEqual([]);
      await page.getByRole('button', { name: 'Collapse panel' }).click();
      await page.waitForTimeout(700);
      expect(await shapesUnderChrome(page)).toEqual([]);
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
      // Zoom in until part of the diagram lies under the chrome, so the panel change has to fit it again.
      for (let i = 0; i < 15 && (await shapesUnderChrome(page)).length === 0; i++) {
        await page.getByTitle('Zoom In').click();
      }
      expect(await shapesUnderChrome(page), 'the zoomed diagram is under the chrome before the panel opens').not.toEqual([]);
      await openProperties(page);
      expect(await shapesUnderChrome(page)).toEqual([]);
    });

    test('notices stack without overlapping each other or the chrome', async ({ page }) => {
      await openApp(page);
      // An API error banner in the prompt card first, so the card and the stack are both full below.
      await send(page, 'mock-error-401');
      await expect(page.getByText('API Error')).toBeVisible();
      await page.setInputFiles('input[type=file]', C8_PLACEHOLDERS);
      await expect(page.getByTestId('placeholder-summary')).toBeVisible();
      await expect(page.getByTestId('import-banner')).toBeVisible();
      await expect(page.getByTestId('completion-toast')).toBeVisible();

      // A backup reminder (a stored diagram, a workspace first seen four days ago), the placeholder list,
      // then the engine alert.
      await page.evaluate(() =>
        localStorage.setItem('bpmn-studio.backupReminder.v1', JSON.stringify({ firstSeenAt: Date.now() - 4 * 86_400_000 })),
      );
      await page.getByRole('button', { name: 'Open diagrams' }).click();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('backup-reminder')).toBeVisible();
      await page.getByTestId('placeholder-summary').getByRole('button').click();
      await expect(page.getByTestId('placeholder-list')).toBeVisible();
      await page.getByLabel('Engine', { exact: true }).selectOption('c7');
      await expect(page.getByTestId('engine-target-blocked')).toBeVisible();
      await shot(page, 'notices-full');

      const rects = await measure(page);
      // The engine alert heads the toast stack, so it is always on screen; later toasts may
      // sit below the fold of the stack when it is this full.
      for (const name of ['blockedAlert', 'issuesBanner', 'promptCard']) {
        expect(rects[name], `${name} is visible`).toBeTruthy();
      }
      expect(overlaps(rects, NOTICES)).toEqual([]);
      expect(overlaps(rects, NOTICES, FIXED_CHROME)).toEqual([]);
      // A crowded stack scrolls; each notice, scrolled to, still takes clicks on its button.
      for (const button of [
        page.getByTestId('engine-target-blocked').getByRole('button'),
        page.getByTestId('import-banner').getByRole('button'),
        page.getByTestId('backup-reminder').getByRole('button', { name: 'Dismiss' }),
      ]) {
        await button.scrollIntoViewIfNeeded();
        await expect.poll(() => onTop(button)).toBe(true);
      }
    });

    test('notices stay clear of the chrome with the properties panel open and the assistant panel open', async ({ page }) => {
      await openApp(page);
      await page.setInputFiles('input[type=file]', C7_NOT_KEPT);
      await expect(page.getByTestId('engine-lossy-warning')).toBeVisible();
      await send(page, 'Create a simple approval process');
      await expect(page.getByRole('button', { name: 'Collapse panel' })).toBeVisible();
      await openProperties(page);
      await shot(page, 'notices-props');
      const rects = await measure(page);
      expect(rects.importBanner, 'import banner is visible').toBeTruthy();
      expect(overlaps(rects, NOTICES)).toEqual([]);
      expect(overlaps(rects, NOTICES, FIXED_CHROME)).toEqual([]);
      expect(overlaps(rects, ['assistant', 'rail', 'palette', 'zoomToolbar', 'watermark', 'header'])).toEqual([]);
    });

    test('dismiss controls are unambiguous and the API error banner can be closed', async ({ page }) => {
      await openApp(page);
      await page.setInputFiles('input[type=file]', C8_PLACEHOLDERS);
      await expect(page.getByTestId('import-banner')).toBeVisible();
      await page.getByLabel('Engine', { exact: true }).selectOption('c7');
      await expect(page.getByTestId('engine-target-blocked')).toBeVisible();
      // One button per label: the engine alert and the import banner no longer share a name.
      await expect(page.getByRole('button', { name: 'Dismiss import warnings' })).toHaveCount(1);
      await expect(page.getByRole('button', { name: 'Dismiss engine message' })).toHaveCount(1);
      await page.getByRole('button', { name: 'Dismiss engine message' }).click();
      await expect(page.getByTestId('engine-target-blocked')).toHaveCount(0);
      await page.getByRole('button', { name: 'Dismiss import warnings' }).click();
      await expect(page.getByTestId('import-banner')).toHaveCount(0);

      await send(page, 'mock-error-401');
      const error = page.getByText('API Error');
      await expect(error).toBeVisible();
      await page.getByTestId('prompt-card').getByRole('button', { name: 'Dismiss' }).click();
      await expect(error).toHaveCount(0);
    });

    test('document warnings share one issues card that folds, and the toast does not repeat the reply', async ({ page }) => {
      await openApp(page);
      await generate(page);
      // The Assistant is open with the reply, so the toast says only what happened.
      const toast = page.getByTestId('completion-toast');
      await expect(toast).toBeVisible();
      await expect(page.getByTestId('assistant-panel')).toBeVisible();
      await expect(toast).not.toContainText('Open the Assistant panel');
      await expect(toast.getByRole('button')).toHaveCount(1); // dismiss only

      await page.setInputFiles('input[type=file]', C8_PLACEHOLDERS);
      const card = page.getByTestId('issues-banner');
      await expect(card).toBeVisible();
      await expect(card).toContainText('Issues (2)');
      await expect(card.getByTestId('import-banner')).toBeVisible();
      await expect(card.getByTestId('placeholder-summary')).toBeVisible();
      await card.getByRole('button', { name: 'Collapse issues' }).click();
      await expect(card.getByTestId('import-banner')).toBeHidden();
      await expect(card.getByRole('button', { name: 'Expand issues' })).toHaveAttribute('aria-expanded', 'false');
      await shot(page, 'issues-folded');
      await card.getByRole('button', { name: 'Expand issues' }).click();
      await expect(card.getByTestId('import-banner')).toBeVisible();
      await page.getByRole('button', { name: 'Dismiss import warnings' }).click();
      await expect(card).toContainText('Issues (1)');
    });
  });
}

test('first run at 1024px: the sheet holds the examples and the composer, and gives way to Properties', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await openApp(page);
  const rects = await measure(page);
  expect(rects.assistant, 'sheet is open on first run').toBeTruthy();
  const heading = page.getByRole('heading', { name: 'Start with an example' });
  await expect(heading).toBeVisible();
  // Examples and the composer are inside the sheet, clear of the palette and each other.
  const example = page.getByRole('button', { name: /^Customer places an order online/ });
  await expect(example).toBeVisible();
  const box = (await example.boundingBox())!;
  const exampleRect = { x: box.x, y: box.y, w: box.width, h: box.height };
  expect(exampleRect.x).toBeGreaterThanOrEqual(rects.assistant.x);
  expect(exampleRect.x + exampleRect.w).toBeLessThanOrEqual(rects.assistant.x + rects.assistant.w);
  expect(hit(exampleRect, rects.promptCard)).toBe(false);
  expect(hit(exampleRect, rects.palette)).toBe(false);
  expect(overlaps(rects, ['assistant', 'palette', 'zoomToolbar', 'watermark', 'header'])).toEqual([]);
  await expect(page.getByRole('button', { name: 'Collapse panel' }), 'nothing to minimize on an empty start').toHaveCount(0);
  await shot(page, 'first-run');

  // Properties below 1280px: the sheet gives way to the rail; Ask AI brings the sheet back and closes Properties.
  await openProperties(page);
  await expect(page.getByTestId('assistant-panel')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Ask AI' })).toBeVisible();
  await page.getByRole('button', { name: 'Ask AI' }).click();
  await expect(page.getByTestId('assistant-panel')).toBeVisible();
  await expect(page.locator('textarea[placeholder^="Describe"]')).toBeFocused();
  await expect(page.getByRole('button', { name: 'Show Properties Panel' })).toBeVisible();
});

test('the sheet slides in about 180ms, and not at all with reduced motion', async ({ page }) => {
  await openApp(page);
  const duration = () => page.getByTestId('assistant-dock').evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(await duration()).toBe('0.18s');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await duration()).toBe('0s');
});

test('the minimized state is kept for the next visit', async ({ page, context }) => {
  await openApp(page);
  await generate(page);
  await page.getByRole('button', { name: 'Collapse panel' }).click();
  await expect(page.getByTestId('assistant-panel')).toBeHidden();
  // A new page has no init script, so it boots from storage like a reload.
  const reloaded = await context.newPage();
  await reloaded.goto('/');
  await expect(reloaded.getByRole('button', { name: 'Expand assistant panel' })).toBeVisible();
  await expect(reloaded.getByTestId('assistant-panel')).toBeHidden();
});

test.describe('narrow screens: the Assistant is a drawer over the canvas', () => {
  test.use({ viewport: { width: 900, height: 800 } });

  test('first run opens it; Escape, the scrim and the button close it', async ({ page }) => {
    await openApp(page);
    const canvas = page.locator('.canvas-area');
    await expect(page.getByTestId('assistant-panel')).toBeVisible();
    await expect(page.getByTestId('assistant-scrim')).toBeVisible();
    await expect(page.locator('textarea[placeholder^="Describe"]')).toBeVisible();
    await shot(page, 'drawer-first-run');
    const sheet = (await page.getByTestId('assistant-panel').boundingBox())!;
    const header = (await page.locator('[data-testid="app-header"]').boundingBox())!;
    expect(Math.abs(sheet.y - (header.y + header.height)), 'drawer starts under the top bar').toBeLessThanOrEqual(1);
    expect(sheet.width).toBeLessThanOrEqual(352);
    // It floats over the canvas: the canvas keeps its 48px-rail position and width.
    const canvasBox = (await canvas.boundingBox())!;
    expect(Math.abs(canvasBox.x - 48)).toBeLessThanOrEqual(1);
    expect(sheet.x + sheet.width, 'drawer reaches over the canvas').toBeGreaterThan(canvasBox.x);

    await page.locator('textarea[placeholder^="Describe"]').focus();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('assistant-panel')).toBeHidden();
    await expect(page.getByTestId('assistant-scrim')).toHaveCount(0);
    await page.getByRole('button', { name: 'Expand assistant panel' }).click();
    await expect(page.getByTestId('assistant-panel')).toBeVisible();
    await page.mouse.click(850, 400);
    await expect(page.getByTestId('assistant-panel')).toBeHidden();
    await page.getByRole('button', { name: 'Ask AI' }).click();
    await expect(page.locator('textarea[placeholder^="Describe"]')).toBeFocused();
  });

  test('with a diagram it starts closed; Ask AI opens it, and Properties closes it', async ({ page }) => {
    await openApp(page);
    await importCoverage(page);
    // The empty start opened the drawer; a click on the scrim closes it.
    await page.mouse.click(850, 400);
    await expect(page.getByTestId('assistant-panel')).toBeHidden();
    const canvasBefore = (await page.locator('.canvas-area').boundingBox())!;
    await page.getByRole('button', { name: 'Ask AI' }).click();
    await expect(page.getByTestId('assistant-panel')).toBeVisible();
    await expect(page.locator('textarea[placeholder^="Describe"]')).toBeFocused();
    const canvasOpen = (await page.locator('.canvas-area').boundingBox())!;
    expect(canvasOpen.width, 'the drawer does not push the canvas').toBe(canvasBefore.width);
    expect(await onTop(page.locator('textarea[placeholder^="Describe"]'))).toBe(true);
    await page.getByRole('button', { name: 'Show Properties Panel' }).click();
    await expect(page.getByTestId('assistant-panel')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Hide Properties Panel' })).toBeVisible();
  });
});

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

test.describe('composer footer in Indonesian', () => {
  test.use({ viewport: { width: 1024, height: 768 }, locale: 'id-ID' });

  test('holds its controls in the narrowest docked sheet', async ({ page }) => {
    await page.addInitScript((baseUrl) => {
      localStorage.setItem(
        'bpmn-ai-storage',
        JSON.stringify({
          state: {
            provider: 'router',
            apiKey: 'test-key',
            isConfigured: true,
            hasAcknowledgedPrivacy: true,
            propertiesPanelCollapsed: true,
            availableModels: [],
            routerBaseUrl: baseUrl,
            routerModels: [{ id: 'mock', label: 'Mock' }],
          },
          version: 0,
        }),
      );
      localStorage.removeItem('bpmn-studio.richGraph.v2');
      localStorage.removeItem('bpmn-studio.chat.v1');
    }, MOCK_BASE_URL);
    await page.goto('/');
    const prompt = page.locator('textarea[placeholder^="Jelaskan"]');
    await expect(prompt).toBeVisible();
    await page.selectOption('#model-float', 'mock');
    await importCoverage(page);
    const before = await chatLength(page);
    await prompt.fill("Add a service task named 'Notify Legal' after 'Manual check' and connect it.");
    await prompt.press('Enter');
    await waitAssistant(page, before);
    await expect(page.getByTestId('prompt-card').getByRole('button', { name: /^Batalkan perubahan AI/ })).toBeVisible();
    const fit = await footerFits(page);
    expect(fit.overflow, 'footer overflows its box').toBeLessThanOrEqual(0);
    expect(fit.outside, 'footer controls outside its box').toBe(0);
    // Properties takes the screen below 1280px: the sheet becomes the rail, in Indonesian too.
    await page.getByRole('button', { name: 'Tampilkan Panel Properti' }).click();
    await expect(page.getByRole('button', { name: 'Buka panel asisten' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tanya AI' })).toBeVisible();
  });
});
