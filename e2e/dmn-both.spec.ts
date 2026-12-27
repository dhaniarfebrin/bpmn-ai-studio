import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { MOCK_BASE_URL, chatLength, openApp, waitAssistant } from './helpers';
import { storedEval } from './storage';

// "Both": a request for a process and the decisions behind it is two commits. The diagram is stored first, then the
// decisions are written and linked to their Business Rule Tasks. When the second commit fails the diagram stays and
// an offer card writes the decisions later.
// Run with `E2E_PORT=5293 MOCK_LLM_PORT=4493 bunx playwright test e2e/dmn-both.spec.ts`.

const MOCK = MOCK_BASE_URL.replace(/\/v1$/, '');
const PROMPT = 'A loan flow with a decision table "Credit risk" and a decision table "Fee tier" mock-both';

async function count(request: APIRequestContext, reset = false): Promise<{ sequence: string[] }> {
  return (await request.get(`${MOCK}/__count${reset ? '?reset=1' : ''}`)).json();
}

const composer = (page: Page) => page.locator('.assistant-composer textarea');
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

async function chat(page: Page): Promise<{ role: string; display: string }[]> {
  return storedEval(page, (store) => JSON.parse(store['bpmn-studio.chat.v1'] || '[]'));
}

test('the process is stored, then its two decisions are written and linked by name', async ({ page, request }) => {
  await openApp(page);
  await count(request, true);

  await ask(page, PROMPT);
  // The second reply follows the first: wait for the decisions.
  await expect.poll(async () => (await stored(page)).includes('Fee tier')).toBe(true);

  expect((await count(request, true)).sequence).toEqual(['route', 'analyze', 'dmn']);
  const xml = await stored(page);
  expect(xml).toContain('Credit risk');
  // The decisions are stored before the links are drawn and the reply is posted.
  await expect.poll(async () => (await chat(page)).at(-1)!.display).toContain('Linked "Fee tier" to the decision.');
  const reply = (await chat(page)).at(-1)!.display;
  expect(reply).toContain('Added 2 decisions.');
  expect(reply).toContain('Linked "Credit risk" to the decision.');
  await expect(page.getByTestId('dmn-offer')).toHaveCount(0);
});

test('a failed second commit keeps the process and offers the decisions; Create writes them without the router', async ({ page, request }) => {
  await openApp(page);
  await count(request, true);

  await ask(page, `${PROMPT} mock-dmn-clarify`);

  await expect(page.getByTestId('dmn-offer')).toBeVisible();
  await expect(page.getByTestId('dmn-offer')).toContainText('Create decision tables for 2 Business Rule Tasks');
  expect(await stored(page)).toBe('');
  expect((await count(request, true)).sequence).toEqual(['route', 'analyze', 'dmn']);
  expect((await chat(page)).at(-1)!.display).toContain('The process is saved.');

  await page.getByTestId('dmn-offer').getByRole('button', { name: 'Create' }).click();
  await expect.poll(async () => (await stored(page)).includes('Fee tier')).toBe(true);

  // No router call, no new diagram: only the decisions call.
  expect((await count(request, true)).sequence).toEqual(['dmn']);
  await expect(page.getByTestId('dmn-offer')).toHaveCount(0);
  // The decisions are stored before the links are drawn and the reply is posted.
  await expect.poll(async () => (await chat(page)).at(-1)!.display).toContain('Linked "Fee tier" to the decision.');
  const reply = (await chat(page)).at(-1)!.display;
  expect(reply).toContain('Linked "Credit risk" to the decision.');
});

test('a plain prompt on an empty canvas costs one call and writes no decisions', async ({ page, request }) => {
  await openApp(page);
  await count(request, true);
  await ask(page, 'A simple approval flow');
  // A short first prompt takes the small subject check, then the one generation call; no router call.
  expect((await count(request, true)).sequence).toEqual(['subject', 'analyze']);
  expect(await stored(page)).toBe('');
});
