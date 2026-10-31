import { expect, test } from '@playwright/test';
import { openApp, send } from './helpers';
import { C7_NOT_KEPT, C8_PLACEHOLDERS, FIXED_CHROME, NOTICES, VIEWPORTS, generate, measure, onTop, openProperties, overlaps, shot } from './ux-helpers';

// Toasts and document issues: where they sit, that they cover nothing, and how they are dismissed.
// Owned by the notice system (notices.tsx, IssuesChip, the toasts).
// Related files: ux-shell (canvas, top clusters), ux-assistant, ux-chrome.

for (const viewport of VIEWPORTS) {
  test.describe(`notices at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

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
