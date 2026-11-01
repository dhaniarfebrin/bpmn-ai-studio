import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers';

// The top-bar Forms button: hidden without a User Task, a count of the forms, the task it opens on, and the fit of the
// left pill on narrow screens.
// Run with `E2E_PORT=5298 MOCK_LLM_PORT=4498 bunx playwright test e2e/forms-topbar.spec.ts`.
// Set FORMS_SHOT_DIR to write a screenshot of each state.
const SHOT_DIR = process.env.FORMS_SHOT_DIR;
async function shot(page: Page, name: string) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

const formsButton = (page: Page) => page.getByTestId('forms-button');
const taskName = (page: Page) => page.getByTestId('form-task-name');

async function openLeaveRequest(page: Page) {
  await openApp(page);
  await page.getByRole('button', { name: /^Leave request/ }).click();
  await expect(page.locator('.djs-element[data-element-id="lane_hr"]')).toBeVisible({
    timeout: 15_000,
  });
}

/** Applies the forms of the mock model to the leave request, then closes the workspace. */
async function applyForms(page: Page) {
  await page.getByRole('button', { name: 'Create forms' }).click();
  await expect(page.getByTestId('review-pill')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('review-apply').click();
  await page.getByTestId('form-done').click();
  await expect(page.getByTestId('form-workspace')).toBeHidden();
}

test('is hidden on an empty diagram', async ({ page }) => {
  await openApp(page);
  await expect(page.getByTestId('decisions-button')).toBeVisible();
  await expect(formsButton(page)).toBeHidden();
});

test('opens the workspace on the first task before any form exists, and Esc returns', async ({ page }) => {
  await openLeaveRequest(page);
  await expect(formsButton(page)).toBeVisible();
  await expect(page.getByTestId('forms-count')).toBeHidden();
  await shot(page, 'topbar-no-forms');

  await formsButton(page).click();
  await expect(page.getByTestId('form-workspace')).toBeVisible();
  await expect(taskName(page)).toHaveText('Fill in leave form');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('form-workspace')).toBeHidden();
});

test('counts the forms and opens on the selected task, else the last one opened', async ({ page }) => {
  await openLeaveRequest(page);
  await applyForms(page);
  const count = page.getByTestId('forms-count');
  await expect(count).toBeVisible();
  await expect(count).toHaveText(/^[1-9]\d*$/);
  await expect(formsButton(page)).toHaveAttribute('title', /Forms: \d+ of \d+ User Tasks have one/);
  await shot(page, 'topbar-forms');

  // The selected User Task wins.
  await page.locator('.djs-element[data-element-id="t_review"]').click();
  await formsButton(page).click();
  await expect(page.getByTestId('form-workspace')).toBeVisible();
  await expect(taskName(page)).toHaveText('Review request');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('form-workspace')).toBeHidden();

  // Nothing selected: the task opened last.
  await page.locator('.djs-container svg[data-element-id]').click({ position: { x: 5, y: 5 } });
  await expect(page.locator('.djs-element.selected')).toHaveCount(0);
  await formsButton(page).click();
  await expect(taskName(page)).toHaveText('Review request');
});

test('does not touch the badge: it still opens the Form tab, not the workspace', async ({ page }) => {
  await openLeaveRequest(page);
  await applyForms(page);
  await page.getByTestId('form-badge').first().click();
  await expect(page.getByTestId('form-workspace')).toBeHidden();
  await expect(page.getByTestId('forms-tab-form')).toHaveAttribute('aria-selected', 'true');
});

// The left pill clips what does not fit. At 768px Forms and Decisions must stay whole inside it. At 390px the pill is
// 128px wide (the right pills take the rest), so the diagram name alone fills it and Decisions was already clipped
// before Forms: there the check is that the clip holds and nothing covers the right pills.
async function measureBar(page: Page) {
  return page.evaluate(() => {
    const rect = (el: Element | null) => {
      const r = el!.getBoundingClientRect();
      return { left: r.left, right: r.right };
    };
    const pills = [...document.querySelectorAll('[data-testid="app-header"] [data-chrome="top"]')];
    return {
      pill: rect(pills[0]),
      nextPill: rect(pills[1]),
      forms: rect(document.querySelector('[data-testid="forms-button"]')),
      decisions: rect(document.querySelector('[data-testid="decisions-button"]')),
      width: window.innerWidth,
    };
  });
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
]) {
  test(`top bar with Forms at ${viewport.width}px`, async ({ page }) => {
    // The template is offered in the wide layout: build the state there, then narrow the window.
    await openLeaveRequest(page);
    await applyForms(page);
    await page.setViewportSize(viewport);
    await expect(page.getByTestId('forms-count')).toBeAttached();
    await page.waitForTimeout(500);
    await shot(page, `topbar-${viewport.width}`);

    const boxes = await measureBar(page);
    expect(boxes.pill.right, 'pill stays left of the right pills').toBeLessThanOrEqual(boxes.nextPill.left);
    expect(boxes.nextPill.left).toBeGreaterThanOrEqual(0);
    if (viewport.width > 390) {
      for (const name of ['forms', 'decisions'] as const) {
        expect(boxes[name].left, `${name} left`).toBeGreaterThanOrEqual(boxes.pill.left);
        expect(boxes[name].right, `${name} right`).toBeLessThanOrEqual(boxes.pill.right + 0.5);
      }
    } else {
      test.info().annotations.push({
        type: 'clipped at 390px',
        description: `forms right ${boxes.forms.right.toFixed(0)}, decisions right ${boxes.decisions.right.toFixed(0)}, pill right ${boxes.pill.right.toFixed(0)}`,
      });
    }
  });
}
