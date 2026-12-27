import { readFile } from 'node:fs/promises';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { MOCK_BASE_URL, chatLength, exportAs, openApp, waitAssistant } from './helpers';
import { storedEval } from './storage';

// Which request goes where, seen from the model calls the mock counts: a plain diagram prompt takes the old path and
// costs one call, a request about decisions goes through the router and writes a table, a router that answers "bpmn"
// or garbage leaves the diagram path, a question about the app is answered from the product facts, and "both" leaves
// a process whose Business Rule Tasks are linked to the tables it made.
// dmn-chat.spec.ts and dmn-both.spec.ts hold the cases of the Decisions workspace and of the offer card.
// Run with `E2E_PORT=5293 MOCK_LLM_PORT=4493 bunx playwright test e2e/dmn-routing.spec.ts`.

const MOCK = MOCK_BASE_URL.replace(/\/v1$/, '');

async function count(request: APIRequestContext, reset = false): Promise<{ counts: Record<string, number>; sequence: string[] }> {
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

async function lastReply(page: Page): Promise<string> {
  return storedEval(page, (store) => {
    const chat = JSON.parse(store['bpmn-studio.chat.v1'] || '[]');
    return String(chat[chat.length - 1]?.display ?? '');
  });
}

async function start(page: Page, request: APIRequestContext) {
  await openApp(page);
  await count(request, true);
}

test('a request for a decision table goes through the router and writes the table', async ({ page, request }) => {
  await start(page, request);

  await ask(page, 'Make a decision table called "Fee tier"');

  expect((await count(request, true)).sequence).toEqual(['route', 'dmn']);
  const xml = await stored(page);
  expect(xml).toContain('Fee tier');
  expect(xml.match(/<dmn:rule /g)).toHaveLength(3);
  const reply = await lastReply(page);
  expect(reply).toContain('Added the Fee tier decision.');
  // The reply names no engine word and no internal tag.
  expect(reply).not.toMatch(/\[(DMN|DECISIONS|REQ)\]|resultVariable|FEEL/);
  // The decisions are stored, the diagram is not touched, and the reply offers the table.
  await expect(page.getByTestId('chat-view-table')).toBeVisible();
  await expect(page.getByTestId('decisions-count')).toHaveText('1');
  expect(await storedEval(page, (store) => (store['bpmn-studio.richGraph.v2'] ?? null))).toBeNull();
});

test('the same request in Indonesian takes the same path', async ({ page, request }) => {
  await start(page, request);

  // (The mock names a table after `called "..."`.)
  await ask(page, 'Buat tabel keputusan baru, called "Tingkat biaya"');

  expect((await count(request, true)).sequence).toEqual(['route', 'dmn']);
  expect(await stored(page)).toContain('Tingkat biaya');
});

test('a router that says "bpmn" leaves the diagram path: the diagram is made, no decisions are written', async ({ page, request }) => {
  await start(page, request);

  await ask(page, 'A leave flow: if the score is below 600 reject, above 700 approve, between 600 and 700 review mock-bpmn');

  expect((await count(request, true)).sequence).toEqual(['route', 'outline', 'analyze']);
  expect(await stored(page)).toBe('');
  expect(await storedEval(page, (store) => (store['bpmn-studio.richGraph.v2'] ?? null))).not.toBeNull();
});

test('a router that answers garbage falls back to the diagram path and writes no decisions', async ({ page, request }) => {
  await start(page, request);

  await ask(page, 'Make a decision table called "Fee tier" mock-route-garbage');

  const seen = await count(request, true);
  expect(seen.sequence[0]).toBe('route');
  expect(seen.sequence).not.toContain('dmn');
  expect(await stored(page)).toBe('');
  // The old path still answers: the user gets a diagram, not an error.
  expect(await storedEval(page, (store) => (store['bpmn-studio.richGraph.v2'] ?? null))).not.toBeNull();
});

test('"does the app support DMN?" is answered from the product facts: it says it is available', async ({ page, request }) => {
  await start(page, request);

  await ask(page, 'apakah app ini support DMN? mock-product-echo');

  expect((await count(request, true)).sequence).toEqual(['route', 'explain']);
  const reply = await lastReply(page);
  expect(reply).toContain('DMN decision tables are available');
  expect(reply).not.toContain('not available');
  // A question changes nothing.
  expect(await stored(page)).toBe('');
});

test('"both": a process and a table for its decision, linked, and the exported process points at the stored table', async ({ page, request }) => {
  await start(page, request);

  await ask(page, 'A loan flow with a decision table "Credit risk" and a decision table "Fee tier" mock-both');
  await expect.poll(async () => (await stored(page)).includes('Fee tier')).toBe(true);
  await expect.poll(async () => lastReply(page)).toContain('Linked "Fee tier" to the decision.');

  expect((await count(request, true)).sequence).toEqual(['route', 'analyze', 'dmn']);
  // One Business Rule Task for each decision, drawn on the canvas.
  await expect(page.locator('.djs-element[data-element-id^="brt_"]')).toHaveCount(2);
  const decisions = [...(await stored(page)).matchAll(/<(?:dmn:)?decision id="([^"]+)" name="([^"]+)"/g)].map((m) => ({ id: m[1], name: m[2] }));
  expect(decisions.map((d) => d.name).sort()).toEqual(['Credit risk', 'Fee tier']);

  const download = page.waitForEvent('download');
  await exportAs(page, 'BPMN');
  const xml = await readFile((await (await download).path()) as string, 'utf8');
  const refs = [...xml.matchAll(/studio:decisionRef="([^"]+)"/g)].map((m) => m[1]).sort();
  expect(refs).toEqual(decisions.map((d) => d.id).sort());
});
