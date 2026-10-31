import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { MOCK_BASE_URL, chatLength, importCoverage, openApp, send, submit, waitAssistant } from './helpers';

// Regression for the layout audit: floating chrome must never cover other chrome. Every check measures
// real geometry (getBoundingClientRect / elementFromPoint), so a restyled overlay that overlaps fails.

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
type Named = Record<string, Rect>;

const SELECTORS = {
  palette: '.djs-palette',
  watermark: '.bjs-powered-by',
  zoomToolbar: 'xpath=//button[@title="Zoom In"]/..',
  header: '[data-testid="app-header"]',
  promptCard: '[data-testid="prompt-card"]',
  assistant: '[data-testid="assistant-panel"]',
  assistantToggle: '[data-testid="assistant-toggle"]',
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
const FIXED_CHROME = ['palette', 'watermark', 'zoomToolbar', 'header', 'promptCard', 'assistant', 'assistantToggle'];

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

// The content box of the canvas overlay: where the chat lays itself out, inside the side padding.
async function overlayContent(page: Page) {
  return page.getByTestId('canvas-overlay').evaluate((el) => {
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return { left: box.left + parseFloat(style.paddingLeft), right: box.right - parseFloat(style.paddingRight) };
  });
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
    for (const name of ['zoomToolbar', 'palette', 'promptCard', 'header']) {
      if (rects[name] && hit(shape, rects[name])) under.push(`${shape.id} under ${name}`);
    }
  return under;
}

for (const viewport of VIEWPORTS) {
  test.describe(`layout at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    for (const withProperties of [false, true]) {
      const state = withProperties ? 'with properties panel' : 'without properties panel';

      test(`open assistant panel covers neither prompt card nor palette, ${state}`, async ({ page }) => {
        await openApp(page);
        await generate(page);
        if (withProperties) await openProperties(page);
        await shot(page, `assistant-${withProperties ? 'props' : 'plain'}`);

        const rects = await measure(page);
        for (const name of ['assistant', 'assistantToggle', 'promptCard', 'palette', 'zoomToolbar', 'watermark']) {
          expect(rects[name], `${name} is visible`).toBeTruthy();
        }
        expect(overlaps(rects, ['assistant', 'assistantToggle', 'promptCard', 'palette', 'zoomToolbar', 'watermark', 'header'])).toEqual([]);
        expect(rects.promptCard.x, 'prompt card right of the palette').toBeGreaterThan(rects.palette.x + rects.palette.w);

        await expect.poll(() => onTop(page.locator('textarea[placeholder^="Describe"]'))).toBe(true);
        await expect.poll(() => onTop(page.locator('.djs-palette .entry').first())).toBe(true);
        await expect.poll(() => onTop(page.locator('.djs-palette .entry').last())).toBe(true);
        await expect.poll(() => onTop(page.getByRole('button', { name: 'Collapse panel' }))).toBe(true);
      });

      test(`composer stays centred and fixed, the assistant sits in the bottom-left corner, ${state}`, async ({ page }) => {
        await openApp(page);
        if (withProperties) await openProperties(page);
        const card = page.getByTestId('prompt-card');
        const box = async () => (await card.boundingBox())!;
        const same = (a: { x: number; y: number; width: number; height: number }, b: typeof a) => {
          for (const key of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(a[key] - b[key]), key).toBeLessThanOrEqual(1);
        };
        const before = await box();
        await expect(page.getByTestId('assistant-toggle')).toHaveCount(0);

        await generate(page);
        await shot(page, `composer-open-${withProperties ? 'props' : 'plain'}`);
        const content = await overlayContent(page);
        const rects = await measure(page);
        const open = await box();
        console.log(`[geometry ${viewport.width}x${viewport.height} ${withProperties ? 'props' : 'plain'}] card=${JSON.stringify(open)} toggle=${JSON.stringify(rects.assistantToggle)} panel=${JSON.stringify(rects.assistant)} content=${JSON.stringify(content)}`);

        // a) centred in the overlay content box.
        expect(Math.abs(open.x + open.width / 2 - (content.left + content.right) / 2), 'card centre vs overlay centre').toBeLessThanOrEqual(1);
        // b) the same box before the first message, with the panel open and collapsed.
        same(open, before);
        // c) the toggle is in the corner, clear of the card.
        expect(rects.assistantToggle, 'toggle is visible').toBeTruthy();
        expect(rects.assistantToggle.x + rects.assistantToggle.w + 16, 'toggle clear of the card').toBeLessThanOrEqual(rects.promptCard.x);
        expect(Math.abs(rects.assistantToggle.x - content.left), 'toggle at the left edge').toBeLessThanOrEqual(1);
        // d) the open panel sits above the toggle and the card, at the same left edge.
        expect(rects.assistant.y + rects.assistant.h, 'panel above the card').toBeLessThanOrEqual(Math.min(rects.promptCard.y, rects.assistantToggle.y));
        expect(Math.abs(rects.assistant.x - content.left), 'panel at the left edge').toBeLessThanOrEqual(1);

        // f) Escape collapses the panel, keeps the focus on the toggle and flips aria-expanded.
        const toggle = page.getByTestId('assistant-toggle');
        await expect(toggle).toHaveAttribute('aria-expanded', 'true');
        await page.getByRole('button', { name: 'Collapse panel' }).focus();
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('assistant-panel')).toHaveCount(0);
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await expect(toggle).toBeFocused();
        await shot(page, `composer-closed-${withProperties ? 'props' : 'plain'}`);
        same(await box(), before);
        const closed = await measure(page);
        expect(closed.assistantToggle.x + closed.assistantToggle.w + 16).toBeLessThanOrEqual(closed.promptCard.x);
        expect(overlaps(closed, ['assistantToggle', 'promptCard', 'palette', 'zoomToolbar', 'watermark', 'header'])).toEqual([]);
        await toggle.click();
        await expect(page.getByTestId('assistant-panel')).toBeVisible();
        same(await box(), before);
      });

      test(`composer footer holds its controls, ${state}`, async ({ page }) => {
        await openApp(page);
        await importCoverage(page);
        await send(page, "Add a service task named 'Notify Legal' after 'Manual check' and connect it.");
        await expect(page.getByTestId('prompt-card').getByRole('button', { name: /^Undo last AI change/ })).toBeVisible();
        await expect(page.getByTestId('assistant-toggle')).toBeVisible();
        if (withProperties) await openProperties(page);
        const fit = await footerFits(page);
        expect(fit.overflow, 'footer overflows its box').toBeLessThanOrEqual(0);
        expect(fit.outside, 'footer controls outside its box').toBe(0);
      });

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
        expect(overlaps(rects, ['watermark'], ['promptCard', 'assistant', 'assistantToggle', 'zoomToolbar', 'header'])).toEqual([]);
      });
    }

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
      expect(overlaps(rects, ['assistant', 'assistantToggle', 'promptCard', 'palette', 'zoomToolbar', 'watermark', 'header'])).toEqual([]);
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

test('the empty state sits above the prompt card and right of the palette with the properties panel open', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await openApp(page);
  await openProperties(page);
  const rects = await measure(page);
  const example = (await page.getByText('Describe a process in your own words').boundingBox())!;
  expect(rects.promptCard).toBeTruthy();
  expect(hit({ x: example.x, y: example.y, w: example.width, h: example.height }, rects.promptCard)).toBe(false);
  expect(hit({ x: example.x, y: example.y, w: example.width, h: example.height }, rects.palette)).toBe(false);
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

  test('holds its controls with the properties panel open', async ({ page }) => {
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
    await page.getByRole('button', { name: 'Tampilkan Panel Properti' }).click();
    await expect(page.locator('.bio-properties-panel').first()).toBeVisible();
    await page.waitForTimeout(700);
    const fit = await footerFits(page);
    expect(fit.overflow, 'footer overflows its box').toBeLessThanOrEqual(0);
    expect(fit.outside, 'footer controls outside its box').toBe(0);
  });
});
