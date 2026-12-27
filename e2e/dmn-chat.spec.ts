import path from 'node:path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { MOCK_BASE_URL, chatLength, importCoverage, openApp, waitAssistant } from './helpers';
import { storedEval } from './storage';

// Decisions from chat: the router decides which requests are about decisions, a plain diagram prompt costs no
// extra call, the item picked in the Decisions workspace is a chip and goes with the request, and questions about
// decisions are answered from the stored decisions.
// Run with `E2E_PORT=5293 MOCK_LLM_PORT=4493 bunx playwright test e2e/dmn-chat.spec.ts`.

const DMN = path.resolve('src/lib/fixtures/dmn/full.dmn');
const MOCK = MOCK_BASE_URL.replace(/\/v1$/, '');

interface Count {
  total: number;
  counts: Record<string, number>;
  sequence: string[];
}

async function count(request: APIRequestContext, reset = false): Promise<Count> {
  return (await request.get(`${MOCK}/__count${reset ? '?reset=1' : ''}`)).json();
}

const composer = (page: Page) => page.locator('.assistant-composer textarea');
const chips = (page: Page) => page.getByTestId('selection-chips');
const stored = (page: Page) =>
  storedEval(page, (store) => {
    const key = Object.keys(store).find((k) => k.startsWith('bpmn-studio.dmn.v1'));
    return key ? (JSON.parse((store[key] ?? null) as string).xml as string) : '';
  });

async function ask(page: Page, text: string) {
  const before = await chatLength(page);
  await composer(page).fill(text);
  await composer(page).press('Enter');
  await waitAssistant(page, before);
}

async function lastReply(page: Page): Promise<string> {
  return storedEval(page, (store) => {
    const chat = JSON.parse(store['bpmn-studio.chat.v1'] || '[]');
    return String(chat[chat.length - 1]?.display ?? '');
  });
}

// Imports the decisions (the workspace opens on them), opens the Risk table and the Assistant.
async function openRisk(page: Page) {
  await openApp(page);
  await page.setInputFiles('input[type=file]', DMN);
  await expect(page.getByTestId('dmn-host')).toHaveAttribute('data-status', 'ready');
  await page.getByTestId('dmn-view-decision').click();
  await expect(page.locator('th[data-col-id]').first()).toBeVisible();
  if (!(await composer(page).isVisible())) await page.getByTestId('assistant-rail').getByRole('button').first().click();
  await expect(composer(page)).toBeVisible();
}

test('a plain diagram prompt costs two small checks, the edit and its follow-up, and no router call', async ({ page, request }) => {
  await openApp(page);
  await importCoverage(page);
  await count(request, true);

  await ask(page, 'Notify Legal after the first task');

  const seen = await count(request, true);
  // The short prompt has no edit verb: it takes the small "is this request concrete?" check and the intent check first, then the edit call.
  // The mock gives the first task two outgoing flows, so the app sends one follow-up edit.
  expect(seen.counts).toEqual({ classify: 1, concrete: 1, ops: 2 });
  expect(seen.sequence).not.toContain('route');
});

test('a question about the diagram keeps its classifier call and makes no router call', async ({ page, request }) => {
  await openApp(page);
  await importCoverage(page);
  await count(request, true);

  await ask(page, 'Explain the timer.');

  expect((await count(request, true)).counts).toEqual({ classify: 1, explain: 1 });
});

test('a row picked in the table is a chip; the request carries it, the row changes, and the chip goes', async ({ page, request }) => {
  await openRisk(page);
  await page.locator('td[data-element-id]').nth(0).click();
  await expect(chips(page).getByText(/^Row 1 · Risk$/)).toBeVisible();
  await count(request, true);

  await ask(page, 'make this row manual review');

  const seen = await count(request, true);
  expect(seen.sequence).toEqual(['route', 'dmn']);
  await expect(page.getByTestId('message-selection')).toContainText('Row 1 · Risk');
  expect(await stored(page)).toContain('"manual review"');
  expect(await lastReply(page)).toContain('Changed the selected row.');
  await expect(chips(page)).toHaveCount(0);
  // The reply offers the table and the workspace has an AI undo for it.
  await expect(page.getByTestId('chat-view-table')).toBeVisible();
  await expect(page.getByTestId('dmn-undo-ai')).toBeVisible();
});

test('the rows the AI changed stay marked in the table', async ({ page }) => {
  await openRisk(page);
  await page.locator('td[data-element-id]').nth(0).click();
  await ask(page, 'make this row manual review');
  await expect(page.locator('tr[data-dm-changed]')).toHaveCount(1);
  await expect(page.locator('tr[data-dm-changed]')).toContainText('manual review');
});

test('the open decision is the context when nothing is picked: a hint, no chip, and "add a rule" needs no selection', async ({ page, request }) => {
  await openRisk(page);
  await expect(chips(page)).toHaveCount(0);
  await expect(page.getByTestId('selection-context')).toHaveText('In: Risk');
  const before = await page.locator('tr[data-dm-changed]').count();
  expect(before).toBe(0);
  await count(request, true);

  await ask(page, 'add a rule for VIP');

  expect((await count(request, true)).sequence).toEqual(['route', 'dmn']);
  expect(await lastReply(page)).toContain('Added a rule to the decision.');
  expect(await stored(page)).toContain('"vip"');
  // The new row is marked, and the history does not list the hint as a picked item.
  await expect(page.locator('tr[data-dm-changed]')).toHaveCount(1);
  await expect(page.getByTestId('message-selection')).toHaveCount(0);
  await expect(page.getByTestId('selection-context')).toHaveText('In: Risk');
});

test('a picked row replaces the hint', async ({ page }) => {
  await openRisk(page);
  await expect(page.getByTestId('selection-context')).toBeVisible();
  await page.locator('td[data-element-id]').nth(0).click();
  await expect(chips(page).getByText(/^Row 1 · Risk$/)).toBeVisible();
  await expect(page.getByTestId('selection-context')).toHaveCount(0);
});

test('the X of a chip takes the row out of the request', async ({ page, request }) => {
  await openRisk(page);
  await page.locator('td[data-element-id]').nth(0).click();
  await expect(chips(page).getByText(/^Row 1 · Risk$/)).toBeVisible();
  await page.getByRole('button', { name: 'Remove Row 1 · Risk from the request' }).click();
  await expect(chips(page)).toHaveCount(0);
  await count(request, true);

  await ask(page, 'add a decision table called "Fee tier"');

  expect(await stored(page)).toContain('Fee tier');
  await expect(page.getByTestId('message-selection')).toHaveCount(0);
});

test('a column header is picked by a click and renamed from chat', async ({ page }) => {
  await openRisk(page);
  await page.locator('th[data-col-id]').first().click();
  await expect(chips(page).getByText(/^Input Age · Risk$/)).toBeVisible();

  await ask(page, 'rename this column label');

  expect(await stored(page)).toContain('label="Renamed column"');
});

test('a question about decisions is answered from the stored decisions, and the tag never shows', async ({ page, request }) => {
  await openRisk(page);
  await page.locator('td[data-element-id]').nth(0).click();
  await count(request, true);

  await ask(page, 'what does this row do? mock-decisions-echo');

  const seen = await count(request, true);
  expect(seen.sequence).toEqual(['route', 'explain']);
  const reply = await lastReply(page);
  expect(reply).toContain('Risk');
  expect(reply).toContain('"Age"');
  expect(reply).toContain('Selected in the Decisions workspace: row 1 of "Risk"');
  expect(reply).not.toContain('[DECISIONS]');
  expect(reply).toContain('(from the decisions)');
  expect(await stored(page)).not.toContain('Renamed column');
});

test('an unreadable router reply falls back to the old path: the diagram is edited', async ({ page, request }) => {
  await openRisk(page);
  await count(request, true);

  await ask(page, 'add a decision table mock-route-garbage');

  const seen = await count(request, true);
  expect(seen.sequence[0]).toBe('route');
  expect(seen.sequence).not.toContain('dmn');
});

test('a refusal from the decisions call is an answer, and nothing changes', async ({ page }) => {
  await openRisk(page);
  const before = await stored(page);

  await ask(page, 'add a decision service mock-dmn-unsupported');

  expect(await lastReply(page)).toContain('Decision services cannot be made here.');
  expect(await stored(page)).toBe(before);
});

test('a decision made from chat is added to the stored file and can be undone from the workspace', async ({ page }) => {
  await openRisk(page);
  const before = await stored(page);

  await ask(page, 'add a decision table called "Fee tier"');

  expect(await stored(page)).toContain('Fee tier');
  await page.getByTestId('dmn-undo-ai').click();
  await expect.poll(() => stored(page)).toBe(before);
});
