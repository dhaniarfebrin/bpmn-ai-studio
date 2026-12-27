import { expect, test, type Page } from '@playwright/test';
import { MOCK_BASE_URL, chatLength, openApp, send, waitAssistant } from './helpers';
import { generate } from './ux-helpers';
import { storedEval } from './storage';

// The chat changes forms: it routes the request, asks the model for typed ops, applies them at once and offers the
// form. Chips and the hint show what the request is about, a draft that waits blocks it, a form kept as it is asks first.
// Run with `E2E_PORT=5294 MOCK_LLM_PORT=4494 bunx playwright test e2e/chat-forms-edit.spec.ts`.

const mockBase = MOCK_BASE_URL.replace(/\/v1$/, '');
const task = (page: Page) => page.locator('.djs-element[data-element-id="task"]').first();
const card = (page: Page, key: string) => page.locator(`[data-testid="form-field"][data-field-key="${key}"]`);
const chips = (page: Page) => page.getByTestId('selection-chips');

interface Fields {
  key: string;
  label: string;
  origin?: string;
  required?: boolean;
  kind: string;
  options?: { label: string }[];
  showIf?: { field: string };
}

async function mockCounts(page: Page) {
  return (await (await page.request.get(`${mockBase}/__count`)).json()) as { counts: Record<string, number> };
}

const resetCounts = (page: Page) => page.request.get(`${mockBase}/__count?reset=1`);

const storedFields = (page: Page) =>
  storedEval(page, (store) => (JSON.parse(store['bpmn-studio.forms.v1'] || 'null')?.forms?.task?.fields ?? []) as Fields[]);

async function lastReply(page: Page): Promise<string> {
  return storedEval(page, (store) => {
    const chat = JSON.parse(store['bpmn-studio.chat.v1'] || '[]');
    return String(chat[chat.length - 1]?.display ?? '');
  });
}

async function ask(page: Page, text: string) {
  const before = await chatLength(page);
  await send(page, text);
  await waitAssistant(page, before);
}

// Opening the form workspace folds the Assistant into its rail: open it again to type.
async function showAssistant(page: Page) {
  const box = page.locator('.assistant-composer textarea');
  if (!(await box.isVisible())) await page.getByRole('button', { name: 'Expand assistant panel' }).click();
  await expect(box).toBeVisible();
}

/** The one-task diagram, then its form written by the mock model: the draft waits for review in the open workspace. */
async function withDraft(page: Page) {
  await openApp(page);
  await generate(page);
  await page.getByRole('button', { name: 'Create forms' }).click();
  await expect(page.getByTestId('review-pill')).toBeVisible({ timeout: 20_000 });
  await showAssistant(page);
}

/** The same, applied: the form workspace stays open on the stored form. */
async function withOpenForm(page: Page) {
  await withDraft(page);
  await page.getByTestId('review-apply').click();
  await expect(page.getByTestId('review-pill')).toBeHidden();
  await expect(card(page, 'fullName')).toBeVisible();
  await showAssistant(page);
  await resetCounts(page);
}

test('adds a field to the selected task: stored at once, an Open form button, two model calls, workspace Undo takes it back', async ({ page }) => {
  await withOpenForm(page);
  await page.getByTestId('form-done').click();
  await task(page).click();
  const elements = await page.locator('.djs-element').count();

  await ask(page, 'tambah field email mock-form-add');

  const { counts } = await mockCounts(page);
  expect(counts).toEqual({ route: 1, formEdit: 1 });
  const fields = await storedFields(page);
  expect(fields.map((field) => field.label)).toEqual(['Full name', 'Leave type', 'Start date', 'End date', 'Reason', 'Email']);
  // Added by the chat: the AI's field, so a later chat edit of it is not reported as the user's.
  expect(fields[5]).toMatchObject({ origin: 'ai', required: true });
  expect(await lastReply(page)).toContain('Email');
  expect(await page.locator('.djs-element').count()).toBe(elements);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.getByTestId('chat-open-form').click();
  await expect(page.getByTestId('form-workspace')).toBeVisible();
  await expect(page.getByTestId('form-field')).toHaveCount(6);
  await page.getByTestId('form-undo').click();
  await expect(page.getByTestId('form-field')).toHaveCount(5);
  await expect.poll(async () => (await storedFields(page)).length).toBe(5);
});

test('picked field shows as a chip, the chip X removes the pick, and "make it required" changes the picked field', async ({ page }) => {
  await withOpenForm(page);

  await card(page, 'reason').click();
  await expect(chips(page).getByText('Reason · Work')).toBeVisible();
  await chips(page).getByRole('button', { name: 'Remove Reason · Work from the request' }).click();
  await expect(chips(page)).toHaveCount(0);
  await expect(card(page, 'reason')).not.toHaveClass(/selected/);

  await card(page, 'reason').click();
  await expect(chips(page).getByText('Reason · Work')).toBeVisible();
  expect((await storedFields(page)).find((field) => field.key === 'reason')?.required).toBeFalsy();

  await ask(page, 'jadikan wajib mock-form-require');

  const { counts } = await mockCounts(page);
  expect(counts).toEqual({ route: 1, formEdit: 1 });
  expect((await storedFields(page)).find((field) => field.key === 'reason')?.required).toBe(true);
  await expect(card(page, 'reason').locator('.ff-req')).toBeVisible();
  // The pick was used up by the applied change.
  await expect(chips(page)).toHaveCount(0);
  await expect(page.getByTestId('message-selection')).toContainText('Reason · Work');
});

test('with the workspace open and nothing picked, the box says which form the request is about', async ({ page }) => {
  await withOpenForm(page);

  await expect(page.locator('.assistant-composer').getByText('In: Work form')).toBeVisible();
  await expect(chips(page)).toHaveCount(0);

  await card(page, 'reason').click();
  await expect(page.locator('.assistant-composer').getByText('In: Work form')).toHaveCount(0);
  await expect(chips(page).getByText('Reason · Work')).toBeVisible();
});

test('picked field plus an options request turns it into a dropdown, and a show-if request is applied', async ({ page }) => {
  await withOpenForm(page);

  await card(page, 'reason').click();
  await ask(page, 'jadikan dropdown mock-form-dropdown');
  let fields = await storedFields(page);
  expect(fields.find((field) => field.key === 'reason')).toMatchObject({ kind: 'select' });
  expect(fields.find((field) => field.key === 'reason')?.options?.map((option) => option.label)).toEqual(['Staff', 'Contractor', 'Intern']);
  expect(fields.find((field) => field.key === 'fullName')).toMatchObject({ kind: 'text' });

  await card(page, 'startDate').click();
  await ask(page, 'tampilkan hanya jika mock-form-showif');
  fields = await storedFields(page);
  expect(fields.find((field) => field.key === 'startDate')?.showIf).toBeTruthy();
  expect(fields.find((field) => field.key === 'endDate')?.showIf).toBeFalsy();
  expect((await mockCounts(page)).counts).toEqual({ route: 2, formEdit: 2 });
});

test('asks a question back when the model cannot tell the field, and says so when it cannot do the request', async ({ page }) => {
  await withOpenForm(page);

  await ask(page, 'ubah itu mock-form-clarify');
  await expect(page.getByText('Which field do you mean?')).toBeVisible();
  expect(await storedFields(page)).toHaveLength(5);

  await ask(page, 'salin dari langkah sebelumnya mock-form-unsupported');
  expect(await lastReply(page)).toContain('Copying a field from an earlier step is not possible here.');
  expect(await storedFields(page)).toHaveLength(5);
  expect((await mockCounts(page)).counts).toEqual({ route: 2, formEdit: 2 });
});

test('a first reply that does not apply is corrected once, and the form changes', async ({ page }) => {
  await withOpenForm(page);

  await ask(page, 'tambah email mock-form-bad');

  expect((await mockCounts(page)).counts).toEqual({ route: 1, formEdit: 2 });
  expect((await storedFields(page)).map((field) => field.label)).toContain('Email');
});

test('"make a form for this task" writes a draft, the Review button opens it and Apply stores it', async ({ page }) => {
  await openApp(page);
  await generate(page);
  await task(page).click();
  await resetCounts(page);

  await ask(page, 'buatkan form untuk task ini mock-form-create');

  const { counts } = await mockCounts(page);
  expect(counts).toEqual({ route: 1, forms: 1 });
  expect(await lastReply(page)).toContain('Draft form ready for 1 task');
  expect(await storedFields(page)).toHaveLength(0);
  const button = page.getByTestId('chat-open-form');
  await expect(button).toContainText('Review');
  await button.click();
  await expect(page.getByTestId('form-workspace')).toBeVisible();
  await expect(page.getByTestId('review-pill')).toBeVisible();
  await page.getByTestId('review-apply').click();
  await expect(page.getByTestId('review-pill')).toBeHidden();
  await expect.poll(async () => (await storedFields(page)).length).toBe(5);
});

test('a draft that waits for review blocks a form change: no form call, a Review button', async ({ page }) => {
  await withDraft(page);
  await resetCounts(page);

  await ask(page, 'tambah field email mock-form-add');

  expect(await lastReply(page)).toContain('An AI draft is waiting for review');
  expect((await mockCounts(page)).counts).toEqual({ route: 1 });
  await expect(page.getByTestId('review-pill')).toBeVisible();
  await expect(page.getByTestId('chat-open-form')).toContainText('Review');
  expect(await storedFields(page)).toHaveLength(0);
});

test('a form kept as it is asks first: Cancel changes nothing, Change anyway applies', async ({ page }) => {
  await withOpenForm(page);
  // Nothing picked: the inspector shows the settings of the form.
  await page.getByTestId('settings-lock').click();
  await expect.poll(() => storedEval(page, (store) => JSON.parse(store['bpmn-studio.forms.v1'] || 'null')?.forms?.task?.meta?.locked)).toBe(true);

  await send(page, 'tambah field email mock-form-add');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Change a form you keep as it is?');
  const before = await chatLength(page);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await waitAssistant(page, before);

  expect(await lastReply(page)).toContain('Nothing was changed');
  expect(await storedFields(page)).toHaveLength(5);
  expect((await mockCounts(page)).counts).toEqual({ route: 1 });

  await send(page, 'tambah field email mock-form-add');
  await expect(dialog).toBeVisible();
  const again = await chatLength(page);
  await dialog.getByRole('button', { name: 'Change anyway' }).click();
  await waitAssistant(page, again);

  expect(await storedFields(page)).toHaveLength(6);
  expect((await mockCounts(page)).counts).toEqual({ route: 2, formEdit: 1 });
});

test('a plain diagram edit with a User Task selected never asks the router', async ({ page }) => {
  await openApp(page);
  await generate(page);
  await task(page).click();
  await resetCounts(page);
  const elements = await page.locator('.djs-element').count();

  await send(page, 'Add a Notify Legal service task');
  // A new step is a structural change: it waits for Apply.
  await page.getByRole('button', { name: 'Apply change' }).click();
  await expect(page.locator('.djs-element[data-element-id="task_notify_legal"]').first()).toBeVisible();

  // The mock gives the first task two outgoing flows, so the app sends one follow-up edit.
  expect((await mockCounts(page)).counts).toEqual({ ops: 2 });
  expect(await page.locator('.djs-element').count()).toBeGreaterThan(elements);
  expect(await storedFields(page)).toHaveLength(0);
});
