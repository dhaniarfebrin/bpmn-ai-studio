import { expect, test, type Page } from '@playwright/test';
import { MOCK_BASE_URL, chatLength, openApp, send, waitAssistant } from './helpers';
import { generate } from './ux-helpers';
import { storedEval } from './storage';

// The chat sees the stored forms: it lists the fields of the selected task, never shows the block tag, and a
// request to change a form changes the form without touching the diagram.
// Run with `E2E_PORT=5290 MOCK_LLM_PORT=4490 bunx playwright test e2e/chat-forms-context.spec.ts`.

const mockBase = MOCK_BASE_URL.replace(/\/v1$/, '');
const task = (page: Page) => page.locator('.djs-element[data-element-id="task"]').first();

async function mockCounts(page: Page) {
  return (await (await page.request.get(`${mockBase}/__count`)).json()) as { counts: Record<string, number> };
}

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

/** The diagram with its form written by the mock model and applied, the way a user does it. */
async function withForm(page: Page) {
  await openApp(page);
  await page.request.get(`${mockBase}/__count?reset=1`);
  await generate(page);
  await page.getByRole('button', { name: 'Create forms' }).click();
  await expect(page.getByTestId('review-pill')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('review-apply').click();
  await page.getByTestId('form-done').click();
  await expect(page.getByTestId('form-badge')).toBeVisible();
}

test('lists the fields of the selected task from its form and never shows the block tag', async ({ page }) => {
  await withForm(page);
  await task(page).click();
  await ask(page, 'form nya sudah ada kan? coba list fields nya mock-forms-echo');

  const reply = await lastReply(page);
  for (const label of ['Full name', 'Leave type', 'Start date', 'End date', 'Reason']) expect(reply).toContain(label);
  expect(reply).toContain('- "Work": form, 5 fields, written by AI, selected');
  expect(reply).not.toContain('[FORMS]');
  expect(reply).toContain('(from the forms)');
});

test('a request to add a field changes the form and never the diagram', async ({ page }) => {
  await withForm(page);
  await task(page).click();
  await page.request.get(`${mockBase}/__count?reset=1`);
  const elements = await page.locator('.djs-element').count();

  await ask(page, 'tambah field email di form ini mock-form-add');

  // The router sends it to the form change: no classifier, no answer call, no diagram edit.
  const { counts } = await mockCounts(page);
  expect(counts.route).toBe(1);
  expect(counts.formEdit).toBe(1);
  expect(counts.classify ?? 0).toBe(0);
  expect(counts.explain ?? 0).toBe(0);
  expect(counts.ops ?? 0).toBe(0);
  expect(counts.edit ?? 0).toBe(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.locator('.djs-element').count()).toBe(elements);
  await expect(task(page).locator('text').first()).toContainText('Work');
  expect(await storedEval(page, (store) => JSON.parse(store['bpmn-studio.forms.v1'] || 'null').forms.task.fields.length)).toBe(6);
});

test('a casual "formnya" prompt with no task selected still reaches the router', async ({ page }) => {
  await withForm(page);
  await page.request.get(`${mockBase}/__count?reset=1`);

  // No "form" as a whole word and no selected task: before the "-nya" fix this never asked the router.
  await ask(page, 'tolong bikinin formnya dong buat yang isi pengajuan, ada nama sama tanggal');

  const { counts } = await mockCounts(page);
  expect(counts.route).toBe(1);
});
