import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { MOCK_BASE_URL, openApp } from './helpers';
import { generate } from './ux-helpers';
import { storedEval } from './storage';

// The manual form editor: palette, cards, drag and drop, inspector, undo, remove.
// Run with `E2E_PORT=5250 MOCK_LLM_PORT=4450 bun run e2e:quick -- e2e/forms-editor.spec.ts`.
const SHOT_DIR = process.env.FORMS_SHOT_DIR;
async function shot(page: Page, name: string) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

const stored = (page: Page) =>
  storedEval(page, (store) => JSON.parse(store['bpmn-studio.forms.v1'] || 'null'));
const storedKeys = async (page: Page) =>
  ((await stored(page))?.forms?.task?.fields ?? []).map((f: { key: string }) => f.key) as string[];
const canvasKeys = (page: Page) =>
  page
    .locator('[data-testid="form-field"]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-field-key')));

/** A one-task diagram, then its form workspace on a blank form. */
async function blankForm(page: Page) {
  await openApp(page);
  await generate(page);
  await page.locator('.djs-element[data-element-id="task"]').first().click();
  await page.getByRole('button', { name: 'Show Properties Panel' }).click();
  await page.getByTestId('forms-tab-form').click();
  await page.getByTestId('form-tab-blank').click();
  await expect(page.getByTestId('form-workspace')).toBeVisible();
  await expect(page.getByTestId('form-palette')).toBeVisible();
}

const fieldByKey = (page: Page, key: string) =>
  page.locator(`[data-testid="form-field"][data-field-key="${key}"]`);
const addByClick = (page: Page, item: string) =>
  page.getByTestId(`palette-${item}`).getByRole('button', { name: /^Add / }).click();

test('starts a blank form, adds fields from the palette and edits them in the inspector', async ({
  page,
}) => {
  await blankForm(page);
  await expect(page.getByTestId('form-blank')).toBeVisible();
  await shot(page, 'blank');

  await addByClick(page, 'text');
  await expect(page.getByTestId('form-field')).toHaveCount(1);
  await expect(page.getByTestId('field-label')).toHaveValue('Short text');
  await expect(page.getByTestId('field-key')).toHaveValue('shortText');

  // The key follows the label until the user writes their own.
  await page.getByTestId('field-label').fill('Full name');
  await expect(page.getByTestId('field-key')).toHaveValue('fullName');
  await page.getByTestId('field-required').click();
  await expect(page.getByTestId('form-field').first()).toContainText('Full name');
  await expect(page.getByTestId('form-field').first().locator('.ff-req')).toBeVisible();

  await addByClick(page, 'select');
  await expect(page.getByTestId('inspector-options')).toBeVisible();
  await expect(page.getByTestId('option-row')).toHaveCount(3);
  await shot(page, 'select-selected');

  await expect.poll(() => storedKeys(page)).toEqual(['fullName', 'choice']);
  await expect(page.getByTestId('form-ai-chip')).toBeHidden();
});

test('reorders with the keyboard and announces each step', async ({ page }) => {
  await blankForm(page);
  for (const item of ['text', 'number', 'date']) await addByClick(page, item);
  expect(await canvasKeys(page)).toEqual(['shortText', 'quantity', 'date']);

  const grip = page.getByTestId('form-field').nth(2).getByTestId('form-grip');
  await grip.focus();
  await page.keyboard.press('Space');
  await page.waitForTimeout(120);
  await expect(page.getByRole('status').filter({ hasText: 'Picked up' })).toBeVisible();
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(120);
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(120);
  await expect(page.getByTestId('form-drop-line')).toBeVisible();
  await expect(page.getByTestId('form-drag-hint')).toContainText('position 1 of 3');
  await page.keyboard.press('Space');
  await expect(page.getByRole('status').filter({ hasText: 'Dropped' })).toBeVisible();
  expect(await canvasKeys(page)).toEqual(['date', 'shortText', 'quantity']);
  await expect.poll(() => storedKeys(page)).toEqual(['date', 'shortText', 'quantity']);
  // Focus is back on the handle of the moved field.
  await expect(page.getByTestId('form-field').first().getByTestId('form-grip')).toBeFocused();

  // Escape puts the field down where it was, and does not close the workspace.
  await page.getByTestId('form-field').nth(1).getByTestId('form-grip').focus();
  await page.keyboard.press('Space');
  await page.waitForTimeout(120);
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(120);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('form-workspace')).toBeVisible();
  expect(await canvasKeys(page)).toEqual(['date', 'shortText', 'quantity']);
});

test('drops a palette field between two fields and moves a card with the pointer', async ({
  page,
}) => {
  await blankForm(page);
  for (const item of ['text', 'date']) await addByClick(page, item);
  const second = page.getByTestId('form-field').nth(1);
  const row = page.getByTestId('palette-number');

  const rowBox = (await row.boundingBox())!;
  const target = (await second.boundingBox())!;
  await page.mouse.move(rowBox.x + 60, rowBox.y + rowBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(rowBox.x + 120, rowBox.y + 10, { steps: 4 });
  await page.mouse.move(target.x + target.width / 2, target.y + 6, { steps: 12 });
  await expect(page.getByTestId('form-placeholder')).toBeVisible();
  await shot(page, 'drag-palette');
  await page.mouse.up();
  expect(await canvasKeys(page)).toEqual(['shortText', 'quantity', 'date']);

  // Move the date card above the first one by its handle.
  const date = page.getByTestId('form-field').nth(2);
  await date.hover();
  const grip = (await date.getByTestId('form-grip').boundingBox())!;
  const first = (await page.getByTestId('form-field').first().boundingBox())!;
  await page.mouse.move(grip.x + 10, grip.y + 10);
  await page.mouse.down();
  await page.mouse.move(grip.x + 14, grip.y - 20, { steps: 4 });
  await page.mouse.move(first.x + first.width / 2, first.y + 8, { steps: 12 });
  await expect(page.getByTestId('form-drop-line')).toBeVisible();
  await expect(page.getByTestId('form-drag-overlay')).toBeVisible();
  await shot(page, 'drag-card');
  await page.mouse.up();
  expect(await canvasKeys(page)).toEqual(['date', 'shortText', 'quantity']);
  await expect.poll(() => storedKeys(page)).toEqual(['date', 'shortText', 'quantity']);
});

test('letting go outside the form cancels the drop', async ({ page }) => {
  await blankForm(page);
  await addByClick(page, 'text');
  const row = (await page.getByTestId('palette-number').boundingBox())!;
  await page.mouse.move(row.x + 60, row.y + row.height / 2);
  await page.mouse.down();
  await page.mouse.move(row.x + 120, row.y + 30, { steps: 4 });
  await page.mouse.move(1100, 700, { steps: 8 });
  await expect(page.getByTestId('form-canvas')).toHaveAttribute('data-invalid', 'true');
  await shot(page, 'drag-invalid');
  await page.mouse.up();
  expect(await canvasKeys(page)).toEqual(['shortText']);
});

test('undo and redo, shortcuts and the removal toast', async ({ page }) => {
  await blankForm(page);
  await addByClick(page, 'text');
  await addByClick(page, 'number');
  await expect(page.getByTestId('form-undo')).toBeEnabled();
  await page.getByTestId('form-undo').click();
  expect(await canvasKeys(page)).toEqual(['shortText']);
  await expect(page.getByTestId('form-redo')).toBeEnabled();
  await page.getByTestId('form-redo').click();
  expect(await canvasKeys(page)).toEqual(['shortText', 'quantity']);

  // Keyboard: Ctrl+Z when focus is not in a text box.
  await page.getByTestId('form-field').first().click();
  await page.keyboard.press('ControlOrMeta+z');
  expect(await canvasKeys(page)).toEqual(['shortText']);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  expect(await canvasKeys(page)).toEqual(['shortText', 'quantity']);

  // Delete shows a toast with Undo, and Undo brings the field back where it was.
  await page.getByTestId('form-field').first().getByTestId('form-field-delete').click();
  await expect(page.getByTestId('forms-removed')).toContainText('Removed');
  expect(await canvasKeys(page)).toEqual(['quantity']);
  await page.getByTestId('forms-removed').getByRole('button', { name: 'Undo' }).click();
  expect(await canvasKeys(page)).toEqual(['shortText', 'quantity']);

  // A text box keeps its own undo: Ctrl+Z there takes back the typing, not a step of the form.
  await page.getByTestId('form-field').first().click();
  await page.getByTestId('field-label').fill('Name');
  expect(await canvasKeys(page)).toEqual(['name', 'quantity']);
  await page.getByTestId('field-label').press('ControlOrMeta+z');
  await expect(page.getByTestId('field-label')).toHaveValue('Short text');
  expect(await canvasKeys(page)).toHaveLength(2);
});

test('duplicates with Ctrl+D, selects several fields and changes them together', async ({
  page,
}) => {
  await blankForm(page);
  for (const item of ['text', 'number', 'date']) await addByClick(page, item);
  const cards = page.getByTestId('form-field');

  await cards.first().click();
  await page.keyboard.press('ControlOrMeta+d');
  expect(await canvasKeys(page)).toEqual(['shortText', 'shortText2', 'quantity', 'date']);

  // Shift-click selects the range; the inspector turns into the multi view.
  await cards.first().click();
  await cards.nth(2).click({ modifiers: ['Shift'] });
  await expect(page.getByTestId('inspector-multi')).toBeVisible();
  await expect(page.getByTestId('inspector-title')).toHaveText('3 fields selected');
  await page.getByTestId('multi-width').getByRole('button', { name: '½' }).click();
  await expect
    .poll(async () =>
      (await stored(page)).forms.task.fields.map((f: { width?: string }) => f.width)
    )
    .toEqual(['half', 'half', 'half', undefined]);
  await page.getByTestId('multi-required').click();
  await expect(cards.locator('.ff-req')).toHaveCount(3);
  await shot(page, 'multi-select');

  // Cmd/Ctrl-click takes one out; delete removes the rest as one step that Undo reverses.
  await cards.nth(1).click({ modifiers: ['ControlOrMeta'] });
  await page.getByTestId('multi-delete').click();
  expect(await canvasKeys(page)).toEqual(['shortText2', 'date']);
  await page.getByTestId('form-undo').click();
  expect(await canvasKeys(page)).toEqual(['shortText', 'shortText2', 'quantity', 'date']);
});

test('validation rules and a show-if rule reach the preview', async ({ page }) => {
  await blankForm(page);
  await addByClick(page, 'select');
  await addByClick(page, 'text');
  await page.getByTestId('field-label').fill('Reason');
  await expect(page.getByTestId('field-key')).toHaveValue('reason');

  // Logic: shown only when the dropdown is the second option.
  await page.getByTestId('insp-tab-logic').click();
  await page.getByTestId('logic-field').selectOption({ label: 'Dropdown' });
  await expect(page.getByTestId('logic-op')).toHaveValue('eq');
  await page.getByTestId('logic-value').selectOption('option2');
  await expect(page.getByTestId('insp-tab-logic')).toContainText('1');
  await expect(page.getByTestId('form-field').nth(1)).toHaveAttribute('data-conditional', 'true');
  await expect(page.getByTestId('form-field').nth(1)).toContainText(
    'Shown if Dropdown is Option 2'
  );
  await shot(page, 'logic');

  // Validation on a number: a minimum above the maximum is flagged on the card, then fixed.
  await addByClick(page, 'number');
  await page.getByTestId('insp-tab-validation').click();
  await page.getByTestId('rule-min').fill('5');
  await page.getByTestId('rule-max').fill('1');
  await expect(page.getByTestId('form-field').nth(2)).toHaveAttribute('data-issue', 'error');
  await expect(page.getByTestId('form-field').nth(2)).toContainText('minimum above its maximum');
  await shot(page, 'validation');
  await page.getByTestId('rule-max').fill('10');
  await expect(page.getByTestId('form-field').nth(2)).not.toHaveAttribute('data-issue', /.+/);

  await page.getByTestId('form-view-preview').click();
  const preview = page.getByTestId('form-paper').getByTestId('form-preview');
  await expect(preview.getByText('Reason')).toBeHidden();
  await preview.getByLabel('Dropdown').selectOption('option2');
  await expect(preview.getByText('Reason')).toBeVisible();
  await preview.getByLabel('Number').fill('3');
  await preview.getByLabel('Number').blur();
  await expect(preview.getByText('Must be at least 5')).toBeVisible();
  await shot(page, 'preview-rules');
});

test('keys are English: suggested from the label, warned when not, refused when malformed', async ({
  page,
}) => {
  await blankForm(page);
  await addByClick(page, 'text');
  await page.getByTestId('field-label').fill('Tanggal mulai');
  await expect(page.getByTestId('field-key')).toHaveValue('startDate');

  // A key the user writes in Indonesian is kept but flagged, with a one-click English replacement.
  await page.getByTestId('field-key').fill('tanggalMulai');
  await expect(page.getByTestId('field-key')).toHaveValue('tanggalMulai');
  await expect(page.getByTestId('key-warning')).toContainText('looks Indonesian');
  await shot(page, 'key-warning');
  await page.getByTestId('key-warning').getByRole('button', { name: 'Use startDate' }).click();
  await expect(page.getByTestId('field-key')).toHaveValue('startDate');
  await expect.poll(() => storedKeys(page)).toEqual(['startDate']);

  // Once the key is the user's own it no longer follows the label.
  await page.getByTestId('field-key').fill('beginsOn');
  await page.getByTestId('field-label').fill('Mulai dari');
  await expect(page.getByTestId('field-key')).toHaveValue('beginsOn');

  // A malformed key is refused with a reason and the stored key stays.
  await page.getByTestId('field-key').fill('Bad key');
  await expect(page.getByRole('alert').filter({ hasText: 'camelCase' })).toBeVisible();
  await page.getByTestId('field-key').blur();
  await expect(page.getByTestId('field-key')).toHaveValue('beginsOn');
  await expect.poll(() => storedKeys(page)).toEqual(['beginsOn']);

  // A taken key is refused too.
  await addByClick(page, 'number');
  await page.getByTestId('field-key').fill('beginsOn');
  await expect(page.getByRole('alert').filter({ hasText: 'already uses this key' })).toBeVisible();
});

test('removes the whole form, with a confirmation and an Undo toast', async ({ page }) => {
  await blankForm(page);
  await addByClick(page, 'text');
  await page.getByTestId('form-menu').click();
  await page.getByTestId('form-remove').click();
  await page.getByTestId('form-remove-confirm').click();
  await expect(page.getByTestId('form-paper').getByTestId('form-empty')).toBeVisible();
  expect(await stored(page)).toMatchObject({ forms: {} });
  await expect(page.getByTestId('forms-removed')).toContainText('Form removed');
  await page.getByTestId('forms-removed').getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByTestId('form-field')).toHaveCount(1);
  await expect.poll(() => storedKeys(page)).toEqual(['shortText']);
});

test('a task with no form can start blank or from a template inside the workspace', async ({
  page,
}) => {
  await openApp(page);
  await generate(page);
  await page.locator('.djs-element[data-element-id="task"]').first().click();
  await page.getByRole('button', { name: 'Show Properties Panel' }).click();
  await page.getByTestId('forms-tab-form').click();
  // The hover ghost on the diagram opens the workspace on that task, where nothing is written yet.
  await page.locator('.djs-element[data-element-id="task"]').first().hover();
  await page.getByTestId('form-ghost-add').click();
  await expect(page.getByTestId('form-paper').getByTestId('form-empty')).toBeVisible();
  expect(await stored(page)).toBeNull();
  await page.getByTestId('start-template-dateRange').click();
  await expect(page.getByTestId('form-field')).toHaveCount(2);
  expect(await canvasKeys(page)).toEqual(['startDate', 'endDate']);
  await expect(page.getByTestId('form-field').first()).toHaveAttribute('data-selected', 'true');
  await shot(page, 'template');
  await page.getByTestId('form-undo').click();
  await expect(page.getByTestId('form-blank')).toBeVisible();
});

test('regenerating keeps what the user changed by hand', async ({ page }) => {
  await openApp(page);
  await generate(page);
  await page.getByRole('button', { name: 'Create forms' }).click();
  await expect(page.getByTestId('review-pill')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('review-apply').click();
  await expect
    .poll(() => storedKeys(page))
    .toEqual(['fullName', 'leaveType', 'startDate', 'endDate', 'reason']);

  // Editing is locked while a draft waits and open again after Apply.
  await page.getByTestId('form-field').first().click();
  await page.getByTestId('field-label').fill('Applicant name');
  await expect
    .poll(async () => (await stored(page)).forms.task.fields[0].label)
    .toBe('Applicant name');
  await expect(page.getByTestId('form-field').first().getByText('Edited')).toBeVisible();

  await page.getByTestId('form-menu').click();
  await page.getByTestId('form-menu-regenerate').click();
  await expect(page.getByTestId('review-pill')).toBeVisible({ timeout: 20_000 });
  // The draft shows the field as the user's, not the model's, and editing is locked until it is applied or discarded.
  const first = page.getByTestId('form-paper').locator('[data-field-key="fullName"]').first();
  await expect(first).toContainText('Applicant name');
  await expect(first).toHaveAttribute('data-review', 'yours');
  await expect(
    page.getByTestId('form-palette').getByRole('button', { name: /^Add Short text/ })
  ).toBeDisabled();
  await page.getByTestId('review-apply').click();
  await expect
    .poll(async () => (await stored(page)).forms.task.fields[0].label)
    .toBe('Applicant name');
  await expect(page.getByTestId('form-field').first()).toContainText('Applicant name');
});

test('form generation uses the model picked in the composer', async ({ page }) => {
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
          routerModels: [
            { id: 'mock', label: 'Mock' },
            { id: 'mock-b', label: 'Mock B' },
          ],
        },
        version: 0,
      })
    );
    if (!sessionStorage.getItem('e2e-fresh')) {
      sessionStorage.setItem('e2e-fresh', '1');
      localStorage.removeItem('bpmn-studio.richGraph.v2');
      localStorage.removeItem('bpmn-studio.chat.v1');
    }
  }, MOCK_BASE_URL);
  const models: string[] = [];
  page.on('request', (request) => {
    const body = request.method() === 'POST' ? (request.postData() ?? '') : '';
    if (body.includes('You design the data-entry forms')) models.push(JSON.parse(body).model);
  });
  await page.goto('/');
  await page.selectOption('#model-float', 'mock-b');
  await generate(page);
  await page.getByRole('button', { name: 'Create forms' }).click();
  await expect(page.getByTestId('review-pill')).toBeVisible({ timeout: 20_000 });
  expect(models).toEqual(['mock-b']);

  // Back on the default: the next generation follows the composer again.
  await page.getByTestId('review-discard').click();
  await page.getByTestId('form-done').click();
  await page.selectOption('#model-float', 'mock');
  await page.locator('.djs-element[data-element-id="task"]').first().click();
  await page.getByRole('button', { name: 'Show Properties Panel' }).click();
  await page.getByTestId('forms-tab-form').click();
  await page.getByTestId('form-tab').getByRole('button', { name: 'Generate with AI' }).click();
  await expect(page.getByTestId('review-pill')).toBeVisible({ timeout: 20_000 });
  expect(models).toEqual(['mock-b', 'mock']);
});

// Screenshots for the design check against the mockup (forms-floating.html #edit). Only with FORMS_SHOT_DIR.
test.describe('screenshots', () => {
  test.skip(!SHOT_DIR, 'set FORMS_SHOT_DIR');
  test.use({ viewport: { width: 1440, height: 900 } });

  test('the editor with a generated form', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: /^Leave request/ }).click();
    await expect(page.locator('.djs-element[data-element-id="lane_hr"]')).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('button', { name: 'Create forms' }).click();
    await expect(page.getByTestId('review-pill')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('review-apply').click();
    await page.waitForTimeout(900);
    await shot(page, 'editor-settings');

    // A field with options, selected: the mockup's #edit.
    await fieldByKey(page, 'leaveType').click();
    await page.waitForTimeout(300);
    await shot(page, 'editor-selected');

    // Mid-drag: a card lifted over the form, the ghost left behind, the line and the hint.
    const reason = fieldByKey(page, 'reason');
    await reason.hover();
    const grip = (await reason.getByTestId('form-grip').boundingBox())!;
    const target = (await fieldByKey(page, 'startDate').boundingBox())!;
    await page.mouse.move(grip.x + 10, grip.y + 10);
    await page.mouse.down();
    await page.mouse.move(grip.x + 14, grip.y - 20, { steps: 4 });
    await page.mouse.move(target.x + 120, target.y + 8, { steps: 12 });
    await page.waitForTimeout(250);
    await shot(page, 'editor-drag');
    await page.keyboard.press('Escape');
    await page.mouse.up();

    // Validation and logic of the reason field, and the palette search.
    await fieldByKey(page, 'reason').click();
    await page.getByTestId('insp-tab-logic').click();
    await page.waitForTimeout(200);
    await shot(page, 'editor-logic');
    await fieldByKey(page, 'fullName').click();
    await page.getByTestId('insp-tab-validation').click();
    await page.waitForTimeout(200);
    await shot(page, 'editor-validation');
    await page.getByPlaceholder('Search fields').fill('date');
    await page.waitForTimeout(150);
    await shot(page, 'editor-search');
  });

  for (const size of [
    { width: 1280, height: 800 },
    { width: 1100, height: 800 },
  ]) {
    test(`the editor at ${size.width}px`, async ({ page }) => {
      await page.setViewportSize(size);
      await blankForm(page);
      for (const item of ['text', 'select', 'date']) await addByClick(page, item);
      await page.waitForTimeout(400);
      await shot(page, `editor-${size.width}`);
    });
  }
});
