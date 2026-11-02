import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { openApp, send } from './helpers';
import { C7_NOT_KEPT, C8_PLACEHOLDERS, FIXED_CHROME, NOTICES, SELECTORS, VIEWPORTS, viewportTag, generate, measure, onTop, openProperties, overlaps, shot } from './ux-helpers';

// Toasts and document issues: where they sit, that they cover nothing, and how they are dismissed.
// Owned by the notice system (notices.tsx, IssuesChip, the toasts).
// Related files: ux-shell (canvas, top clusters), ux-assistant, ux-chrome.

// A chat error banner, an import with placeholders, a backup reminder, the placeholder list and the engine alert:
// every notice at once.
async function fillNoticeStack(page: Page) {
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
}

for (const viewport of VIEWPORTS) {
  test.describe(`notices at ${viewport.width}x${viewport.height}`, { tag: viewportTag(viewport) }, () => {
    test.use({ viewport });

    test('notices stack without overlapping each other or the chrome', async ({ page }) => {
      await fillNoticeStack(page);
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

    test('a long message stays on one line, cut with an ellipsis, and the full text is the tooltip', async ({ page }) => {
      await openApp(page);
      const name = `${'a-very-long-diagram-name-'.repeat(4)}end.bpmn`;
      // A first import gives the chat a message, so the Assistant can be minimized; then its replies show in the toast.
      await page.setInputFiles('input[type=file]', C8_PLACEHOLDERS);
      await expect(page.getByTestId('completion-toast')).toBeVisible();
      await page.getByRole('button', { name: 'Collapse panel' }).click();
      await expect(page.getByTestId('assistant-panel')).toBeHidden();
      await page.setInputFiles('input[type=file]', { name, mimeType: 'application/xml', buffer: fs.readFileSync(C8_PLACEHOLDERS) });
      const toast = page.getByTestId('completion-toast');
      await expect(toast).toBeVisible();
      await page.waitForTimeout(400); // the entrance animation
      const box = (await toast.boundingBox())!;
      expect(Math.round(box.height), 'one line: the snackbar keeps its 44px').toBe(44);
      const text = toast.locator('.snack-text');
      expect(await text.evaluate((el) => el.scrollWidth > el.clientWidth), 'the line is cut, not wrapped').toBe(true);
      expect(await text.getAttribute('title')).toContain(name);
    });

    test('a toast is a snackbar at the bottom centre of the free canvas', async ({ page }) => {
      await openApp(page);
      await page.setInputFiles('input[type=file]', C8_PLACEHOLDERS);
      await expect(page.getByTestId('import-banner')).toBeVisible();
      await page.getByLabel('Engine', { exact: true }).selectOption('c7');
      const toast = page.getByTestId('engine-target-blocked');
      await expect(toast).toBeVisible();
      await page.waitForTimeout(300); // the entrance animation
      const box = async (loc: ReturnType<typeof page.locator>) => (await loc.boundingBox())!;
      let rect = await box(toast);
      // The stack grows upward: its last snackbar is 12px above the bottom edge. 14px radius, clear of the view pill.
      const lowest = await page
        .getByTestId('notice-stack')
        .evaluate((stack) => Math.max(...[...stack.children].map((el) => el.getBoundingClientRect().bottom)));
      expect(Math.abs(viewport.height - lowest - 12)).toBeLessThan(1.5);
      expect(await toast.evaluate((el) => getComputedStyle(el).borderRadius)).toBe('14px');
      const view = await box(page.locator(SELECTORS.zoomToolbar));
      expect(rect.x + rect.width).toBeLessThanOrEqual(view.x);
      const assistant = await box(page.getByTestId('assistant-panel'));
      expect(rect.x).toBeGreaterThanOrEqual(assistant.x + assistant.width);

      // With the Assistant minimized and no card on the right, it centres on the viewport.
      await page.getByRole('button', { name: 'Collapse panel' }).click();
      await page.waitForTimeout(500);
      rect = await box(toast);
      expect(Math.abs(rect.x + rect.width / 2 - viewport.width / 2)).toBeLessThan(1.5);
      expect(rect.x + rect.width).toBeLessThanOrEqual(view.x);
      // Properties on the right: it keeps clear of that card.
      await openProperties(page);
      rect = await box(toast);
      const props = await box(page.getByTestId('properties-panel'));
      expect(rect.x + rect.width).toBeLessThanOrEqual(props.x);
    });

    test('the issues chip sits in the top-left cluster and its popover hangs under it', async ({ page }) => {
      await openApp(page);
      await expect(page.getByTestId('issues-chip')).toHaveCount(0);
      await page.setInputFiles('input[type=file]', C8_PLACEHOLDERS);
      const chip = page.getByTestId('issues-chip');
      const card = page.getByTestId('issues-banner');
      await expect(chip).toBeVisible();
      await expect(card).toBeVisible();
      await page.waitForTimeout(300);
      const header = (await page.getByTestId('app-header').locator('[data-chrome="top"]').first().boundingBox())!;
      const c = (await chip.boundingBox())!;
      const p = (await card.boundingBox())!;
      // Inside the first pill, 26px high, warning colours.
      expect(c.x).toBeGreaterThanOrEqual(header.x);
      expect(c.x + c.width).toBeLessThanOrEqual(header.x + header.width);
      expect(Math.round(c.height)).toBe(26);
      expect(await chip.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 246, 229)');
      // The popover starts below the cluster, at the slot top, and not left of the chip.
      expect(Math.round(p.y)).toBe(64);
      expect(p.x).toBeGreaterThanOrEqual(c.x - 1);
      expect(await card.evaluate((el) => getComputedStyle(el).borderRadius)).toBe('14px');
      await shot(page, 'issues-chip-popover');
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
      // The header counts items, not sections: 2 import warnings and 6 placeholders.
      await expect(card).toContainText('Issues (8)');
      await expect(card.getByTestId('import-banner')).toBeVisible();
      await expect(card.getByTestId('placeholder-summary')).toBeVisible();
      // The chip in the top-left cluster stands for the popover.
      const chip = page.getByTestId('issues-chip');
      await expect(chip).toHaveText('Issues (8)');
      await expect(chip).toHaveAttribute('aria-expanded', 'true');
      await card.getByRole('button', { name: 'Collapse issues' }).click();
      await expect(card).toBeHidden();
      await expect(chip).toHaveAttribute('aria-expanded', 'false');
      await shot(page, 'issues-folded');
      await chip.click();
      await expect(card.getByTestId('import-banner')).toBeVisible();
      await page.getByRole('button', { name: 'Dismiss import warnings' }).click();
      await expect(card).toContainText('Issues (6)');
      await expect(card.getByTestId('import-banner')).toBeHidden();
      await expect(card.getByTestId('placeholder-summary')).toBeVisible();
    });
  });
}

test.describe('following the chat never scrolls the canvas area', () => {
  test.use({ viewport: { width: 1200, height: 1027 } });

  test('after the chat follows a message the canvas area stays unscrolled and the issues popover stays below the top bar', async ({ page }) => {
    await fillNoticeStack(page);
    const card = page.getByTestId('issues-banner');
    await expect(card).toBeVisible();
    // The chat follows a new message with a smooth scroll; give it time to finish before reading.
    await page.waitForTimeout(1000);
    expect(await page.locator('.canvas-area').evaluate((el) => el.scrollTop)).toBe(0);
    const header = await page.getByTestId('app-header').boundingBox();
    const popover = await card.boundingBox();
    expect(popover!.y).toBeGreaterThanOrEqual(header!.y + header!.height);
  });
});
