import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers';

// The walkthrough (presenter view) on the leave request template: Prev and Next, the data that flows, a decision that
// follows an entered value, the keyboard, and Escape.
// Run with `VITE_FORMS=true E2E_PORT=5290 MOCK_LLM_PORT=4490 bun run e2e:quick -- e2e/forms-walkthrough.spec.ts`.
test.skip(process.env.VITE_FORMS !== 'true', 'forms are behind VITE_FORMS');

const SHOT_DIR = process.env.FORMS_SHOT_DIR;
async function shot(page: Page, name: string) {
  if (!SHOT_DIR) return;
  await page.waitForTimeout(500);
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

/** The leave request with the forms of the mock model applied, then the walkthrough open on the first step. */
async function startWalkthrough(page: Page) {
  await openApp(page);
  await page.getByRole('button', { name: /^Leave request/ }).click();
  await expect(page.locator('.djs-element[data-element-id="lane_hr"]')).toBeVisible({
    timeout: 15_000,
  });
  await page.getByRole('button', { name: 'Create forms' }).click();
  await expect(page.getByTestId('review-pill')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('review-apply').click();
  await page.getByTestId('form-done').click();
  await expect(page.getByTestId('form-workspace')).toBeHidden();
  await page.getByRole('button', { name: 'Show Properties Panel' }).click();
  await page.getByTestId('forms-tab-form').click();
  await page.getByTestId('walk-start').click();
  await expect(page.getByTestId('walkthrough')).toBeVisible();
}

const title = (page: Page) => page.getByTestId('walk-title');
const position = (page: Page) => page.getByTestId('walk-position');
const current = (page: Page) => page.locator('.djs-element.wk-current');

test.use({ viewport: { width: 1440, height: 900 } });

test('steps through the process with Prev and Next, lighting the step on the canvas', async ({
  page,
}) => {
  await startWalkthrough(page);
  await expect(title(page)).toHaveText('Need time off');
  await expect(position(page)).toHaveText('Step 1 of 8');
  await expect(page.getByTestId('walk-prev')).toBeDisabled();
  await expect(current(page)).toHaveAttribute('data-element-id', 'start');
  // The editing chrome is gone.
  await expect(page.getByTestId('properties-panel')).toBeHidden();
  await expect(page.locator('.djs-palette')).toBeHidden();
  await shot(page, 'start');

  await page.getByTestId('walk-next').click();
  await expect(title(page)).toHaveText('Fill in leave form');
  await expect(current(page)).toHaveAttribute('data-element-id', 't_form');
  const form = page.getByTestId('form-preview');
  await expect(form.getByLabel('Full name')).toHaveValue('Rina Wijaya');
  await expect(form.getByLabel('Leave type')).toHaveValue('annual');
  await expect(form.getByText('Reason')).toBeHidden();
  await shot(page, 'form-first');

  // What was typed in the first form shows in the next one.
  await form.getByLabel('Full name').fill('Budi Santoso');
  await page.getByTestId('walk-next').click();
  await expect(title(page)).toHaveText('Review request');
  await expect(page.getByTestId('form-preview').locator('.ff-display-value').first()).toHaveText(
    'Budi Santoso'
  );
  await shot(page, 'form-second');

  await page.getByTestId('walk-prev').click();
  await expect(title(page)).toHaveText('Fill in leave form');
  await expect(page.getByTestId('form-preview').getByLabel('Full name')).toHaveValue(
    'Budi Santoso'
  );
});

test('a decision follows the value entered, and the presenter can pick another branch', async ({
  page,
}) => {
  await startWalkthrough(page);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(title(page)).toHaveText('Review request');

  // Approved by default: the decision after the review says Yes and the process goes on to the length check.
  await page.keyboard.press('ArrowRight');
  await expect(title(page)).toHaveText('Approved by manager?');
  await expect(page.getByTestId('walk-because')).toContainText('Approve this request?');
  await expect(page.getByTestId('walk-branch').first()).toHaveAttribute('aria-pressed', 'true');
  await expect(position(page)).toHaveText('Step 4 of 8');
  await shot(page, 'decision-yes');

  // Say No in the review: the path turns to the rejection and gets shorter.
  await page.keyboard.press('ArrowLeft');
  await page.getByTestId('form-preview').getByRole('button', { name: 'No', exact: true }).click();
  await page.keyboard.press('Tab');
  await page.getByTestId('walk-next').click();
  await expect(title(page)).toHaveText('Approved by manager?');
  await expect(page.getByTestId('walk-branch').nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(position(page)).toHaveText('Step 4 of 6');
  await shot(page, 'decision-no');
  await page.getByTestId('walk-next').click();
  await expect(title(page)).toHaveText('Notify employee: rejected');
  await expect(page.getByTestId('walk-body')).toContainText('runs by itself');
  await page.getByTestId('walk-next').click();
  await expect(title(page)).toHaveText('Leave rejected');
  await expect(page.getByTestId('walk-next')).toBeDisabled();
  await expect(page.getByTestId('walk-collected')).toContainText('Rina Wijaya');
  await shot(page, 'end');

  // Pick the other branch by hand at the decision.
  await page.getByTestId('walk-prev').click();
  await page.getByTestId('walk-prev').click();
  await page.getByTestId('walk-branch').first().click();
  await expect(page.getByTestId('walk-because')).toHaveAttribute('data-reason', 'manual');
  await expect(position(page)).toHaveText('Step 4 of 8');
});

test('Escape leaves, keeps the diagram untouched and brings the chrome back', async ({ page }) => {
  await startWalkthrough(page);
  const before = await page.evaluate(() => localStorage.getItem('bpmn-studio.richGraph.v2'));
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('walkthrough')).toBeHidden();
  await expect(page.getByTestId('form-workspace')).toBeHidden();
  await expect(current(page)).toHaveCount(0);
  await expect(page.getByTestId('properties-panel')).toBeVisible();
  await expect(page.locator('.djs-element[data-element-id="t_form"]')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('bpmn-studio.richGraph.v2'))).toBe(before);
});
