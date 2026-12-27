import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { submit } from '../../e2e/helpers';
import { TEXT, answerCalls, answerWith, clearNotices, fit, hideContextPad, openApp, shot, type Lang } from './shots';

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

// The mock model drafts the forms; Apply keeps them and opens the form workspace on the first task.
async function createForms(page: Page) {
  await leaveRequestTemplate(page);
  await page.getByRole('button', { name: 'Create forms' }).click();
  await expect(page.getByTestId('review-pill')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('review-apply').click();
  await expect(page.getByTestId('form-workspace')).toBeVisible();
}

// The Export menu of a diagram with forms: the video walkthrough needs them.
async function openExportMenu(page: Page) {
  await createForms(page);
  await page.getByTitle('Back to the diagram').click();
  await expect(page.getByTestId('form-workspace')).toBeHidden();
  await clearNotices(page);
  await fit(page);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
}

test('forms', async ({ page }) => {
  await createForms(page);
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

test('outline', async ({ page }) => {
  await answerWith(page, 'outline a new BPMN diagram', JSON.stringify({
    phases: ['Employee files the leave request', 'Manager reviews the request', 'HR approves long leave', 'HR deducts the leave balance', 'Employee gets the confirmation'],
    decisions: [
      { question: 'Does the manager approve?', onNo: 'The employee is told and the request ends as rejected.' },
      { question: 'Does HR approve leave of more than 5 days?', onNo: 'The employee is told that HR rejected it, and the request ends.' },
    ],
  }));
  await openApp(page);
  await submit(page, TEXT.en.prompt);
  await expect(page.getByRole('button', { name: 'Draw this' })).toBeVisible();
  await shot(page, 'outline', OUT);
});

// A question about the leave-request template, answered with a fixed text.
async function ask(page: Page, question: string, answer: string) {
  await leaveRequestTemplate(page);
  await clearNotices(page);
  await answerWith(page, 'classify a user request', JSON.stringify({ intent: 'talk' }));
  await answerWith(page, 'answer questions about an existing BPMN process', answer);
  await submit(page, question);
}

test('findings', async ({ page }) => {
  await ask(page, 'Can you check this diagram for problems?', [
    'The main path is complete, but two things can go wrong.',
    'FINDING: t_review | The request can wait forever when the manager does not answer | Add a reminder to the manager after 2 days',
    'FINDING: t_deduct | Nothing happens when the HRIS update fails | Add an error path that tells HR to correct the balance by hand',
  ].join('\n'));
  await expect(page.getByTestId('chat-finding')).toHaveCount(2);
  await clearNotices(page);
  await fit(page);
  await page.getByTestId('chat-finding').first().getByRole('button', { name: /^Show on diagram/ }).click();
  await shot(page, 'findings', OUT);
});

test('reading', async ({ page }) => {
  await ask(page, 'Who does what in this process?', [
    '### Who does what',
    '',
    '| Role | Steps | Decides |',
    '|---|---|---|',
    '| Employee | Fills in the leave form | - |',
    '| Manager | Reviews the request | Whether the leave is approved |',
    '| HR | Approves long leave, deducts the balance in the HRIS, confirms to the employee | Leave of more than 5 days |',
    '',
    '**Good to know**',
    '',
    '- Leave of 5 days or less never reaches HR for approval.',
    '- A rejected request always ends with a message to the employee.',
  ].join('\n'));
  await expect(page.getByTestId('assistant-panel').getByRole('table')).toBeVisible();
  await clearNotices(page);
  await page.getByRole('button', { name: 'Widen for reading' }).click();
  await shot(page, 'reading', OUT);
});

test('export-menu', async ({ page }) => {
  await openExportMenu(page);
  await expect(page.getByRole('menuitem', { name: 'Video walkthrough…' })).toBeEnabled();
  await shot(page, 'export-menu', OUT);
});

test('requirements', async ({ page }) => {
  await leaveRequestTemplate(page);
  await clearNotices(page);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Requirements document…' }).click();
  await expect(page.getByTestId('rd-paper')).toBeVisible();
  await clearNotices(page);
  await shot(page, 'requirements', OUT);
});

test('video', async ({ page }) => {
  await openExportMenu(page);
  await page.getByRole('menuitem', { name: 'Video walkthrough…' }).click();
  await expect(page.getByTestId('video-dialog')).toBeVisible();
  await expect(page.getByTestId('video-cost')).toBeVisible();
  await shot(page, 'video', OUT);
});
