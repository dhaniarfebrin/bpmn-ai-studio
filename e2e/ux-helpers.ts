import fs from 'node:fs';
import path from 'node:path';
import { expect, type Locator, type Page } from '@playwright/test';
import { submit } from './helpers';

// Shared by the ux-*.spec.ts files (shell, assistant, chrome, notices).
// Regression for the layout audit: chrome must never cover other chrome. Every check measures
// real geometry (getBoundingClientRect / elementFromPoint), so a restyled panel that overlaps fails.
// Layout under test: a full-bleed canvas with floating cards over it: the top bar's pills, the Assistant card (or
// a small card when minimized) with the palette beside it, the properties card, the view cluster. The composer is
// docked at the bottom of the Assistant card. Below 1280px only one of the two cards is open; below 1024px the
// Assistant is a drawer over a scrim.

export const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 900 },
  { width: 1200, height: 1027 },
  { width: 1024, height: 768 },
];

export const PRIMARY_VIEWPORT = { width: 1280, height: 900 };

// Fix rounds skip the other sizes (`--grep-invert @viewport-matrix`, `bun run e2e:quick`); the gate (`bun run e2e`) runs all.
export function viewportTag(viewport: { width: number; height: number }) {
  return viewport.width === PRIMARY_VIEWPORT.width && viewport.height === PRIMARY_VIEWPORT.height
    ? []
    : ['@viewport-matrix'];
}

export const C8_PLACEHOLDERS = path.resolve('src/lib/fixtures/camunda/c8/multi-instance.bpmn');
export const C7_NOT_KEPT = path.resolve('e2e/fixtures/camunda/camunda-7-import-not-kept.bpmn');

// Set UX_SHOT_DIR to also write a screenshot of each checked state.
const SHOT_DIR = process.env.UX_SHOT_DIR;
export async function shot(page: Page, name: string) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const { width, height } = page.viewportSize()!;
  await page.screenshot({ path: path.join(SHOT_DIR, `fix-layout-${name}_${width}x${height}.png`) });
}

export type Rect = { x: number; y: number; w: number; h: number };
export type Rect2 = { x: number; y: number; width: number; height: number };
export type Named = Record<string, Rect>;

export const SELECTORS = {
  palette: '.djs-palette',
  watermark: '.bjs-powered-by',
  zoomToolbar: 'xpath=//button[@title="Zoom In"]/..',
  header: '[data-testid="app-header"]',
  promptCard: '[data-testid="prompt-card"]',
  assistant: '[data-testid="assistant-panel"]',
  rail: '[data-testid="assistant-rail"]',
  canvas: '.canvas-area',
  properties: '[data-testid="properties-panel"]',
  blockedAlert: '[data-testid="engine-target-blocked"]',
  placeholderSummary: '[data-testid="placeholder-summary"]',
  importBanner: '[data-testid="import-banner"]',
  toast: '[data-testid="completion-toast"]',
  backupReminder: '[data-testid="backup-reminder"]',
  issuesBanner: '[data-testid="issues-banner"]',
} as const;

// Toasts scroll inside their stack; the issues card (import and placeholder sections) does not.
export const TOASTS = ['blockedAlert', 'toast', 'backupReminder'];
export const NOTICES = [...TOASTS, 'issuesBanner'];
// What a notice may never cover: the canvas chrome and the chat.
export const FIXED_CHROME = ['palette', 'watermark', 'zoomToolbar', 'header', 'promptCard', 'assistant', 'rail', 'properties'];

export const hit = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

// Visible rectangles. A notice scrolled out of the (scrolling) notice stack is clipped to it; one
// clipped away entirely has nothing on screen to overlap, so it is left out.
export async function measure(page: Page): Promise<Named> {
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
export function overlaps(rects: Named, names: string[], others: string[] = names): string[] {
  const found = new Set<string>();
  for (const a of names)
    for (const b of others) {
      if (a === b || !rects[a] || !rects[b]) continue;
      if (hit(rects[a], rects[b])) found.add([a, b].sort().join(' x '));
    }
  return [...found];
}

// The element on top at the centre of `target` must be the target itself or inside it.
export async function onTop(target: Locator): Promise<boolean> {
  return target.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return !!top && (el === top || el.contains(top));
  });
}

export async function openProperties(page: Page) {
  await page.getByRole('button', { name: 'Show Properties Panel' }).click();
  // The panel slides for 300ms, then the diagram is fitted again.
  await expect(page.locator('.bio-properties-panel').first()).toBeVisible();
  await page.waitForTimeout(700);
}

// The composer footer must hold all its controls inside its own box.
export async function footerFits(page: Page) {
  return page.getByTestId('composer-footer').evaluate((footer) => {
    const box = footer.getBoundingClientRect();
    const outside = [...footer.querySelectorAll('button, select')].filter((el) => {
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && (rect.left < box.left - 0.5 || rect.right > box.right + 0.5);
    }).length;
    return { overflow: footer.scrollWidth - footer.clientWidth, outside };
  });
}

export async function generate(page: Page) {
  await submit(page, 'Create a simple approval process');
  await expect(page.getByRole('button', { name: 'Collapse panel' })).toBeVisible();
  await expect(page.locator('.djs-element').first()).toBeVisible();
}

// Diagram shapes (pools and lanes aside) whose box overlaps a piece of chrome: every visible `data-chrome` element
// (the pills, both cards, the view pill, the issues popover, the snackbars) and the palette.
export async function shapesUnderChrome(page: Page): Promise<string[]> {
  const { shapes, chrome } = await page.evaluate(() => {
    const visible = (el: Element) => {
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      return style.visibility !== 'hidden' && style.display !== 'none' && box.width > 0 && box.height > 0;
    };
    const rectOf = (el: Element) => {
      const box = el.getBoundingClientRect();
      return { x: box.x, y: box.y, w: box.width, h: box.height };
    };
    return {
      shapes: [...document.querySelectorAll('g.djs-shape')].map((el) => {
        const box = el.querySelector('.djs-visual')?.getBoundingClientRect();
        return { id: el.getAttribute('data-element-id') ?? '', x: box?.x ?? 0, y: box?.y ?? 0, w: box?.width ?? 0, h: box?.height ?? 0 };
      }),
      chrome: [...document.querySelectorAll('[data-chrome], .djs-palette')].filter(visible).map((el) => ({
        name: el.getAttribute('data-testid') ?? el.getAttribute('data-chrome') ?? 'palette',
        ...rectOf(el),
      })),
    };
  });
  const diagram = shapes.filter((shape) => shape.w > 0 && !/^(Participant|pool_|Pool_|Lane|lane_)/.test(shape.id));
  expect(diagram.length).toBeGreaterThan(0);
  const under: string[] = [];
  for (const shape of diagram)
    for (const card of chrome) {
      if (hit(shape, card)) under.push(`${shape.id} under ${card.name}`);
    }
  return under;
}

// Pans the diagram sideways (wheel) until part of it lies under a piece of chrome. The canvas is full-bleed, so
// zooming alone does not get there: the diagram grows around the centre of a free canvas. The wheel turns a third
// down the canvas, clear of the view pill and the snackbar at the bottom edge.
export async function pushUnderChrome(page: Page) {
  const { width, height } = page.viewportSize()!;
  await page.mouse.move(width / 2, height / 3);
  for (let i = 0; i < 12 && (await shapesUnderChrome(page)).length === 0; i++) {
    await page.mouse.wheel(150, 0);
    await page.waitForTimeout(60);
  }
}
