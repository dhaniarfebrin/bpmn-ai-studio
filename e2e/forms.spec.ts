import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { MOCK_BASE_URL, openApp, submit } from './helpers';
import { generate } from './ux-helpers';
import { storedEval, writeKey } from './storage';

// User Task forms: offer, generate, inline review, Apply, preview, reload, badges, re-attach.
// Run with `E2E_PORT=5240 MOCK_LLM_PORT=4440 bun run e2e:quick -- e2e/forms.spec.ts`.
// Set FORMS_SHOT_DIR to write a screenshot of each state.
const SHOT_DIR = process.env.FORMS_SHOT_DIR;
async function shot(page: Page, name: string) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

const storedForms = (page: Page) =>
  storedEval(page, (store) => JSON.parse(store['bpmn-studio.forms.v1'] || 'null'));

async function mockCounts(page: Page) {
  const base = MOCK_BASE_URL.replace(/\/v1$/, '');
  return (await (await page.request.get(`${base}/__count`)).json()) as {
    counts: Record<string, number>;
  };
}

/** The mock counts per worker and keeps counting across tests: start a test from zero. */
async function resetMockCounts(page: Page) {
  const base = MOCK_BASE_URL.replace(/\/v1$/, '');
  await page.request.get(`${base}/__count?reset=1`);
}

async function startForms(page: Page) {
  await generate(page);
  await expect(page.getByTestId('forms-offer')).toBeVisible();
  await page.getByRole('button', { name: 'Create forms' }).click();
  await expect(page.getByTestId('form-workspace')).toBeVisible();
  await expect(page.getByTestId('review-pill')).toBeVisible({ timeout: 20_000 });
}

test('offers forms after the first diagram, writes a draft, and stores it only on Apply', async ({
  page,
}) => {
  await openApp(page);
  await resetMockCounts(page);
  await startForms(page);
  await shot(page, 'review');

  // The draft is on the paper as new fields; nothing is stored yet.
  const paper = page.getByTestId('form-paper');
  await expect(paper.getByText('Full name')).toBeVisible();
  await expect(paper.locator('[data-review="new"]').first()).toBeVisible();
  await expect(page.getByTestId('review-pill')).toContainText('5 new');
  expect(await storedForms(page)).toBeNull();
  expect((await mockCounts(page)).counts.forms).toBe(1);

  await page.getByTestId('review-apply').click();
  await expect(page.getByTestId('review-pill')).toBeHidden();
  await expect.poll(async () => (await storedForms(page)) !== null).toBe(true);
  const stored = await storedForms(page);
  expect(Object.keys(stored.forms)).toEqual(['task']);
  expect(stored.forms.task.fields.map((f: { key: string }) => f.key)).toEqual([
    'fullName',
    'leaveType',
    'startDate',
    'endDate',
    'reason',
  ]);
  expect(stored.names.task).toBe('Work');

  await page.getByTestId('form-done').click();
  await expect(page.getByTestId('form-workspace')).toBeHidden();
  await expect(page.getByTestId('form-badge')).toBeVisible();
  await expect(page.getByTestId('form-badge')).toContainText('5');
});

test('Discard drops the draft and leaves the stored forms alone', async ({ page }) => {
  await openApp(page);
  await startForms(page);
  await page.getByTestId('review-discard').click();
  await expect(page.getByTestId('review-pill')).toBeHidden();
  expect(await storedForms(page)).toBeNull();
  await expect(page.getByTestId('form-empty')).toBeVisible();
  // Escape goes back to the diagram.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('form-workspace')).toBeHidden();
  await expect(page.locator('.djs-element').first()).toBeVisible();
});

// The init script of openApp clears the saved diagram on every load: a new page reads storage like a reload would.
async function reopen(page: Page): Promise<Page> {
  const next = await page.context().newPage();
  await next.goto('/');
  await expect(next.locator('.djs-element').first()).toBeVisible();
  return next;
}

test('a form survives a reload and previews in the Form tab', async ({ page: first }) => {
  await openApp(first);
  await startForms(first);
  await first.getByTestId('review-apply').click();
  await first.getByTestId('form-done').click();
  const page = await reopen(first);
  await first.close();
  await expect(page.getByTestId('form-badge')).toBeVisible();

  // Selecting the task and opening the tab shows the live preview.
  await page.locator('.djs-element[data-element-id="task"]').first().click();
  await page.getByRole('button', { name: 'Show Properties Panel' }).click();
  await page.getByTestId('forms-tab-form').click();
  const preview = page.getByTestId('form-preview');
  await expect(preview).toBeVisible();
  await expect(preview.getByText('Reason')).toBeHidden();
  await preview.getByLabel('Leave type').selectOption('other');
  await expect(preview.getByText('Reason')).toBeVisible();

  // Submit with required fields empty: the summary and field errors show, nothing is sent.
  await preview.getByRole('button', { name: 'Submit' }).click();
  await expect(preview.getByRole('alert').first()).toContainText('fields before sending');
  await expect(preview.getByText('This is required').first()).toBeVisible();
  await expect(preview.getByText('Preview only')).toBeHidden();
  await shot(page, 'form-tab');

  // The bpmn-js panel is only hidden under the Form tab, not unmounted.
  await page.getByTestId('forms-tab-properties').click();
  await expect(page.locator('.bio-properties-panel').first()).toBeVisible();
});

test('shows ghost cards while the model writes', async ({ page }) => {
  await openApp(page);
  await submit(page, 'Create a simple approval process mock-forms-slow');
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect(page.getByTestId('forms-offer')).toBeVisible();
  await page.getByRole('button', { name: 'Create forms' }).click();
  await expect(page.getByTestId('review-writing')).toBeVisible();
  await expect(page.getByTestId('form-skeleton').first()).toBeVisible();
  await expect(page.getByTestId('form-ghost').first()).toBeVisible({ timeout: 10_000 });
  await shot(page, 'writing');
  await expect(page.getByTestId('review-pill')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('form-ghost')).toHaveCount(0);
});

test('Cancel stops the writing and keeps nothing', async ({ page }) => {
  await openApp(page);
  await submit(page, 'Create a simple approval process mock-forms-slow');
  await page.getByRole('button', { name: 'Create forms' }).click();
  await expect(page.getByTestId('review-writing')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByTestId('review-writing')).toBeHidden();
  await expect(page.getByTestId('review-pill')).toBeHidden();
  expect(await storedForms(page)).toBeNull();
});

test('a form moves to a task that kept its name but got a new id, and says so', async ({
  page: first,
}) => {
  await openApp(first);
  await generate(first);
  const writes = await first.evaluate(() => {
    const writes: [string, string][] = [];
    const store = (key: string, value: string) => writes.push([key, value]);
    const field = { id: 'f1', origin: 'user', key: 'fullName', kind: 'text', label: 'Full name' };
    const form = { schemaVersion: 1, taskId: 'old_task', fields: [field], meta: {} };
    store(
      'bpmn-studio.forms.v1',
      JSON.stringify({
        version: 1,
        savedAt: new Date().toISOString(),
        forms: { old_task: form },
        names: { old_task: 'Work' },
      })
    );
    return writes;
  });
  for (const [key, value] of writes) await writeKey(first, key, value);
  const page = await reopen(first);
  await first.close();
  await expect(page.getByTestId('forms-reattached')).toContainText('Moved 1 form');
  await expect.poll(async () => Object.keys((await storedForms(page)).forms)).toEqual(['task']);
});

test('the Form tab lists the tasks and offers to write them all', async ({ page }) => {
  await openApp(page);
  await generate(page);
  await page.getByRole('button', { name: 'Show Properties Panel' }).click();
  await page.getByTestId('forms-tab-form').click();
  await expect(page.getByTestId('forms-panel')).toBeVisible();
  await expect(page.getByTestId('forms-row')).toHaveCount(1);
  await expect(page.getByTestId('forms-row')).toContainText('No form');
  await page.getByTestId('forms-generate-all').click();
  await expect(page.getByTestId('review-pill')).toBeVisible({ timeout: 20_000 });
});

// Screenshots for the design check against the mockup (forms-floating.html #edit, #ai). Only with FORMS_SHOT_DIR.
test.describe('screenshots', () => {
  test.skip(!SHOT_DIR, 'set FORMS_SHOT_DIR');
  test.use({ viewport: { width: 1440, height: 900 } });

  test('the workspace in review and read-only, the badges and the Form tab', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: /^Leave request/ }).click();
    await expect(page.locator('.djs-element[data-element-id="lane_hr"]')).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('button', { name: 'Create forms' }).click();
    await expect(page.getByTestId('review-pill')).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(400);
    await shot(page, 'ai-review');
    await page.getByRole('button', { name: 'Next task' }).click();
    await page.waitForTimeout(200);
    await shot(page, 'ai-review-task2');
    await page.getByTestId('review-apply').click();
    await page.getByRole('button', { name: 'Previous task' }).click();
    await page.waitForTimeout(300);
    await shot(page, 'edit-readonly');
    await page.getByTestId('form-view-preview').click();
    await page.waitForTimeout(300);
    await shot(page, 'preview');
    await page.getByTestId('form-done').click();
    await page.waitForTimeout(500);
    await shot(page, 'diagram-badges');
    await page.getByRole('button', { name: 'Show Properties Panel' }).click();
    await page.waitForTimeout(700);
    await page.locator('.djs-element[data-element-id="t_review"]').first().click();
    await page.getByTestId('forms-tab-form').click();
    await page.waitForTimeout(300);
    await shot(page, 'form-tab-task');
    await page.mouse.click(700, 30);
    await page.waitForTimeout(300);
    await shot(page, 'form-tab-list');
  });
});

// The model named a message like the User Task. The app draws the task as `task_2`, so the diagram it stores must call it
// that too: the Form tab, the forms offer and the badge all look the task up by the id on the canvas.
test('a User Task whose id a message took still has its Form tab, offer and form, also after a reload', async ({
  page: first,
}) => {
  await openApp(first);
  await submit(first, 'Create a simple approval process mock-id-collide');
  await expect(first.locator('.djs-element[data-element-id="task_2"]').first()).toBeVisible();
  await expect(first.getByTestId('forms-offer')).toBeVisible();

  await first.locator('.djs-element[data-element-id="task_2"]').first().click();
  await first.getByRole('button', { name: 'Show Properties Panel' }).click();
  await first.getByTestId('forms-tab-form').click();
  await expect(first.getByTestId('form-empty')).toBeVisible();
  await expect(first.getByText('not in the saved diagram yet')).toBeHidden();
  const graph = await storedEval(first, (store) => JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph);
  expect(graph.elements.map((e: { id: string }) => e.id)).toContain('task_2');
  expect(graph.messages.map((m: { id: string }) => m.id)).toEqual(['task']);

  // A form written for the task is keyed by the id the canvas shows, and survives a reload.
  await first.getByTestId('forms-offer').getByRole('button', { name: 'Create forms' }).click();
  await expect(first.getByTestId('review-pill')).toBeVisible({ timeout: 20_000 });
  await first.getByTestId('review-apply').click();
  await first.getByTestId('form-done').click();
  await expect.poll(async () => Object.keys((await storedForms(first))?.forms ?? {})).toEqual(['task_2']);
  await expect(first.getByTestId('form-badge')).toBeVisible();
  const page = await reopen(first);
  await first.close();
  await expect(page.getByTestId('form-badge')).toBeVisible();
  // The panel was left open, and the page remembers that.
  await page.locator('.djs-element[data-element-id="task_2"]').first().click();
  await page.getByTestId('forms-tab-form').click();
  await expect(page.getByTestId('form-preview')).toBeVisible();
});

// A diagram and forms saved by v0.8.1, with the task stored under the id the message took: opening it heals both.
test('a diagram saved with the clashing id is healed at load, and its form follows the task', async ({ page }) => {
  await openApp(page);
  const writes = await page.evaluate(() => {
    const writes: [string, string][] = [];
    const store = (key: string, value: string) => writes.push([key, value]);
    const stamp = '2026-01-01T00:00:00.000Z';
    const graph = {
      version: 1,
      description: 'Orders',
      meta: { createdAt: stamp, updatedAt: stamp, originalPrompt: '', editHistory: [] },
      process: { id: 'Process_old', name: 'Old', kind: 'process' },
      messages: [{ id: 'task', name: 'Work request' }],
      elements: [
        { id: 'start', type: 'bpmn:StartEvent', name: 'Start' },
        { id: 'task', type: 'bpmn:UserTask', name: 'Work' },
        { id: 'end', type: 'bpmn:EndEvent', name: 'End' },
      ],
      flows: [
        { id: 'flow_1', from: 'start', to: 'task', kind: 'sequence' },
        { id: 'flow_2', from: 'task', to: 'end', kind: 'sequence' },
      ],
    };
    store('bpmn-studio.richGraph.v2', JSON.stringify({ version: 2, savedAt: stamp, graph }));
    store(
      'bpmn-studio.forms.v1',
      JSON.stringify({
        version: 1,
        savedAt: stamp,
        forms: { task: { schemaVersion: 1, taskId: 'task', fields: [{ id: 'f1', origin: 'user', key: 'name', kind: 'text', label: 'Name' }], meta: {} } },
        names: { task: 'Work' },
      }),
    );
    return writes;
  });
  for (const [key, value] of writes) await writeKey(page, key, value);
  const reopened = await page.context().newPage();
  // Not through openApp: its init script would clear the diagram saved above.
  await reopened.goto('/');
  await expect(reopened.locator('.djs-element[data-element-id="task_2"]').first()).toBeVisible();
  await expect(reopened.getByTestId('form-badge')).toBeVisible();
  await expect.poll(async () => Object.keys((await storedForms(reopened))?.forms ?? {})).toEqual(['task_2']);
  await reopened.locator('.djs-element[data-element-id="task_2"]').first().click();
  await reopened.getByRole('button', { name: 'Show Properties Panel' }).click();
  await reopened.getByTestId('forms-tab-form').click();
  await expect(reopened.getByTestId('form-preview')).toBeVisible();
});

// Option A: a reference to a message the model never listed keeps its link; the message is created.
test('a send task that points at an unlisted message keeps the link and gets the message', async ({ page }) => {
  await openApp(page);
  await submit(page, 'Create a simple approval process mock-ref-missing');
  await expect(page.locator('.djs-element[data-element-id="notify"]').first()).toBeVisible();
  const graph = await storedEval(page, (store) => JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph);
  expect(graph.messages).toEqual([{ id: 'notify_msg', name: 'Notify' }]);
  expect(graph.elements.find((e: { id: string }) => e.id === 'notify').ref).toBe('notify_msg');
  // Nothing was dropped, so no warning about a removed link.
  await expect(page.getByText('so the link was removed')).toBeHidden();
});

