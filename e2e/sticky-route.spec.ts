import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { MOCK_BASE_URL, chatLength, openApp, send, waitAssistant } from './helpers';
import { storedEval, writeKey } from './storage';

// A short answer to a form or decisions question has no form or decisions word in it. It still has to go back to the
// router with that context, not to the diagram edit path ("I could not find anything to change for that request").
// Run with `E2E_PORT=5308 MOCK_LLM_PORT=4508 bunx playwright test e2e/sticky-route.spec.ts`.

const mockBase = MOCK_BASE_URL.replace(/\/v1$/, '');
const TASKS = ['Collect Documents', 'Extend Probation', 'Verify Documents'];

type Count = { counts: Record<string, number>; sequence: string[] };
const count = async (request: APIRequestContext, reset = false): Promise<Count> =>
  (await request.get(`${mockBase}/__count${reset ? '?reset=1' : ''}`)).json();

const lastAssistant = (page: Page) =>
  storedEval(page, (store) => {
    const chat = JSON.parse(store['bpmn-studio.chat.v1'] || '[]');
    return chat[chat.length - 1] as { display: string; route?: string };
  });

async function ask(page: Page, text: string) {
  const before = await chatLength(page);
  await send(page, text);
  await waitAssistant(page, before);
}

const storedRequired = (page: Page) =>
  storedEval(page, (store) => {
    const forms = JSON.parse(store['bpmn-studio.forms.v1'] || 'null')?.forms ?? {};
    return ['ut_1', 'ut_2', 'ut_3'].map((id) => forms[id]?.fields[0]?.required === true);
  });

/** A diagram of three User Tasks, each with a one-field form, saved the way the app stores them, then reopened. */
async function withThreeForms(page: Page): Promise<Page> {
  await openApp(page);
  const writes = await page.evaluate((names) => {
    const writes: [string, string][] = [];
    const store = (key: string, value: string) => writes.push([key, value]);
    const stamp = '2026-01-01T00:00:00.000Z';
    const ids = names.map((_, i) => `ut_${i + 1}`);
    const chain = ['start', ...ids, 'end'];
    const graph = {
      version: 1,
      description: 'Onboarding',
      meta: { createdAt: stamp, updatedAt: stamp, originalPrompt: '', editHistory: [] },
      process: { id: 'Process_onboarding', name: 'Onboarding', kind: 'process' },
      elements: [
        { id: 'start', type: 'bpmn:StartEvent', name: 'Start' },
        ...ids.map((id, i) => ({ id, type: 'bpmn:UserTask', name: names[i] })),
        { id: 'end', type: 'bpmn:EndEvent', name: 'End' },
      ],
      flows: chain.slice(1).map((to, i) => ({ id: `flow_${i + 1}`, from: chain[i], to, kind: 'sequence' })),
    };
    store('bpmn-studio.richGraph.v2', JSON.stringify({ version: 2, savedAt: stamp, graph }));
    store(
      'bpmn-studio.forms.v1',
      JSON.stringify({
        version: 1,
        savedAt: stamp,
        forms: Object.fromEntries(
          ids.map((id) => [id, { schemaVersion: 1, taskId: id, fields: [{ id: 'f1', origin: 'user', key: 'name', kind: 'text', label: 'Nama' }], meta: {} }]),
        ),
        names: Object.fromEntries(ids.map((id, i) => [id, names[i]])),
      }),
    );
    return writes;
  }, TASKS);
  for (const [key, value] of writes) await writeKey(page, key, value);
  // Not through openApp: its init script would clear the diagram saved above.
  const reopened = await page.context().newPage();
  await page.close();
  await reopened.goto('/');
  await expect(reopened.locator('.djs-element[data-element-id="ut_3"]').first()).toBeVisible();
  await reopened.selectOption('#model-float', 'mock');
  await count(reopened.request, true);
  return reopened;
}

test('naming two tasks after a form question changes those two forms, through the router', async ({ page: first }) => {
  const page = await withThreeForms(first);

  await ask(page, 'mock-form-clarify rename the fields of the forms');
  expect(await lastAssistant(page)).toMatchObject({ route: 'form' });
  expect((await count(page.request, true)).sequence).toEqual(['route']);

  // No form word, nothing selected: only the last reply says what this is.
  await ask(page, '"Collect Documents" and "Extend Probation"');

  expect((await count(page.request, true)).sequence).toEqual(['route', 'formEdit']);
  expect(await storedRequired(page)).toEqual([true, true, false]);
  const reply = await lastAssistant(page);
  expect(reply.display).toContain('Updated 2 forms.');
  expect(reply.display).not.toContain('could not find');
  expect(reply.route).toBe('form');
});

test('a short answer to a decisions question goes back to the router and the decisions call', async ({ page, request }) => {
  await openApp(page);
  await count(request, true);

  await ask(page, 'Make a decision table called "Fee tier" mock-dmn-clarify');
  expect(await lastAssistant(page)).toMatchObject({ display: 'Which amount limit should the decision use?', route: 'dmn' });

  await ask(page, '5000');

  expect((await count(request, true)).sequence).toEqual(['route', 'dmn', 'route', 'dmn']);
  expect((await lastAssistant(page)).route).toBe('dmn');
});

test('the same short message after a plain turn is not routed', async ({ page, request }) => {
  await openApp(page);
  await count(request, true);

  await ask(page, 'Explain the process.');
  await ask(page, '5000');

  const { counts } = await count(request, true);
  expect(counts.route ?? 0).toBe(0);
});
