import path from 'node:path';
import { expect, test } from '@playwright/test';
import { submit } from '../../e2e/helpers';
import { TEXT, answerCalls, clearNotices, fit, hideContextPad, openApp, shot, type Lang } from './shots';

// Writes the README screenshots into docs/screenshots/ (or SHOTS_DIR). Run with `bun run screenshots`.
// The app runs against the mock LLM server of the e2e suite. Two calls are answered here, so the pictures show a real
// leave-request process and a real answer instead of the mock's placeholders: the diagram call returns the leave-request
// template as the model's reply, and the question call returns a fixed answer. Everything else goes to the mock.

const OUT = path.resolve(process.env.SHOTS_DIR || 'docs/screenshots');
const DMN = path.resolve('scripts/screenshots/fixtures/leave-approval.dmn');
const C8_FILE = path.resolve('scripts/screenshots/fixtures/leave-c8.bpmn');

async function leaveRequestFromSentence(page: Page, lang: Lang) {
  await answerCalls(page, lang);
  await openApp(page);
  await submit(page, TEXT[lang].prompt);
  await expect(page.locator('.djs-element[data-element-id="lane_hr"]').first()).toBeVisible({ timeout: 15_000 });
  await submit(page, TEXT[lang].question);
  await expect(page.getByTestId('assistant-panel').getByText(TEXT[lang].answer, { exact: true })).toBeVisible();
  await clearNotices(page);
  await fit(page);
}

test('diagram-en', async ({ page }) => {
  await leaveRequestFromSentence(page, 'en');
  await shot(page, 'diagram-en', OUT);
});

test.describe('Indonesian interface', () => {
  test.use({ locale: 'id-ID' });
  test('diagram-id', async ({ page }) => {
    await leaveRequestFromSentence(page, 'id');
    await shot(page, 'diagram-id', OUT);
  });
});

test('empty-state', async ({ page }) => {
  // Taller than the others so the whole list of templates fits above the composer.
  await page.setViewportSize({ width: 1440, height: 1100 });
  await openApp(page);
  await expect(page.getByRole('heading', { name: 'What process do you want to map?' })).toBeVisible();
  await shot(page, 'empty-state', OUT);
});

test('settings', async ({ page }) => {
  // A first visit: the privacy notice accepted, no key yet, so Settings opens on the default provider.
  await page.addInitScript(() => {
    localStorage.setItem('bpmn-ai-storage', JSON.stringify({ state: { hasAcknowledgedPrivacy: true }, version: 0 }));
  });
  await page.goto('/');
  await expect(page.getByRole('dialog')).toBeVisible();
  await shot(page, 'settings', OUT);
});

async function leaveRequestTemplate(page: Page) {
  await openApp(page);
  await page.getByRole('button', { name: /^Leave request/ }).click();
  await expect(page.locator('.djs-element[data-element-id="lane_hr"]').first()).toBeVisible({ timeout: 15_000 });
}

test('forms', async ({ page }) => {
  await leaveRequestTemplate(page);
  // The mock model drafts the forms; Apply keeps them.
  await page.getByRole('button', { name: 'Create forms' }).click();
  await expect(page.getByTestId('review-pill')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('review-apply').click();
  // Applying the drafts opens the form workspace on the first task.
  await expect(page.getByTestId('form-workspace')).toBeVisible();
  await expect(page.getByTestId('form-task-name')).toHaveText('Fill in leave form');
  await page.getByTestId('form-field').nth(1).click({ timeout: 5_000 });
  await clearNotices(page);
  await shot(page, 'forms', OUT);
});

test('decisions', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('decisions-button').click();
  await page.getByTestId('dmn-empty').waitFor();
  await page.setInputFiles('input[type=file]', DMN);
  await expect(page.getByTestId('dmn-host')).toHaveAttribute('data-status', 'ready');
  if (await page.getByTestId('dmn-view-decision').isEnabled()) await page.getByTestId('dmn-view-decision').click();
  await expect(page.locator('th[data-col-id]').first()).toBeVisible();
  await clearNotices(page);
  await shot(page, 'decisions', OUT);
});

test('properties', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', C8_FILE);
  await expect(page.getByTestId('engine-issue')).toHaveCount(2);
  await page.getByRole('button', { name: 'Show Properties Panel' }).click();
  await expect(page.locator('.bio-properties-panel').first()).toBeVisible();
  // "Show" selects the step of the check and opens the field it is about.
  await page.getByTestId('engine-issue').filter({ hasText: 'Run notification process' }).getByRole('button', { name: 'Show' }).click();
  await expect(page.locator('.bio-properties-panel-entry.has-error').first()).toBeVisible();
  await clearNotices(page);
  await shot(page, 'properties', OUT);
});

test('selection', async ({ page }) => {
  await leaveRequestTemplate(page);
  await clearNotices(page);
  await fit(page);
  await hideContextPad(page);
  await page.locator('.djs-element[data-element-id="t_review"] .djs-hit').first().click({ force: true });
  await page.locator('.djs-element[data-element-id="g_ok"] .djs-hit').first().click({ force: true, modifiers: ['Shift'] });
  await expect(page.getByTestId('selection-chips')).toContainText('Review request');
  await expect(page.getByTestId('selection-chips')).toContainText('Approved by manager?');
  await page.locator('.assistant-composer textarea').fill('Add a reminder after 2 days if nobody answered');
  await shot(page, 'selection', OUT);
});
