import { expect, test, type Page } from '@playwright/test';
import { MOCK_BASE_URL, chatLength, openApp, send, waitAssistant } from './helpers';
import { storedEval, writeKey } from './storage';

// "Update all forms" with more forms than one model call carries (5): the chat splits them into batches, runs them one
// after the other and stores all of them as one change, with one Undo.
// Run with `E2E_PORT=5306 MOCK_LLM_PORT=4506 bunx playwright test e2e/chat-forms-batch.spec.ts`.

const mockBase = MOCK_BASE_URL.replace(/\/v1$/, '');
const TASKS = 7;

async function mockCounts(page: Page) {
  return (await (await page.request.get(`${mockBase}/__count`)).json()) as { counts: Record<string, number> };
}

const storedRequired = (page: Page) =>
  storedEval(page, (store) => {
    const forms = JSON.parse(store['bpmn-studio.forms.v1'] || 'null')?.forms ?? {};
    return Object.keys(forms)
      .sort()
      .map((id) => forms[id].fields[0].required === true);
  });

async function lastReply(page: Page): Promise<string> {
  return storedEval(page, (store) => {
    const chat = JSON.parse(store['bpmn-studio.chat.v1'] || '[]');
    return String(chat[chat.length - 1]?.display ?? '');
  });
}

/** A diagram of seven User Tasks, each with a one-field form, saved the way the app stores them, then reopened. */
async function withSevenForms(page: Page): Promise<Page> {
  await openApp(page);
  const writes = await page.evaluate((count) => {
    const writes: [string, string][] = [];
    const store = (key: string, value: string) => writes.push([key, value]);
    const stamp = '2026-01-01T00:00:00.000Z';
    const ids = Array.from({ length: count }, (_, i) => `ut_${i + 1}`);
    const graph = {
      version: 1,
      description: 'Onboarding',
      meta: { createdAt: stamp, updatedAt: stamp, originalPrompt: '', editHistory: [] },
      process: { id: 'Process_onboarding', name: 'Onboarding', kind: 'process' },
      elements: [
        { id: 'start', type: 'bpmn:StartEvent', name: 'Start' },
        ...ids.map((id, i) => ({ id, type: 'bpmn:UserTask', name: `Step ${i + 1}` })),
        { id: 'end', type: 'bpmn:EndEvent', name: 'End' },
      ],
      flows: ['start', ...ids, 'end'].slice(1).map((to, i) => ({ id: `flow_${i + 1}`, from: ['start', ...ids, 'end'][i], to, kind: 'sequence' })),
    };
    store('bpmn-studio.richGraph.v2', JSON.stringify({ version: 2, savedAt: stamp, graph }));
    store(
      'bpmn-studio.forms.v1',
      JSON.stringify({
        version: 1,
        savedAt: stamp,
        forms: Object.fromEntries(
          ids.map((id) => [id, { schemaVersion: 1, taskId: id, fields: [{ id: 'f1', origin: 'user', key: 'name', kind: 'text', label: 'Name' }], meta: {} }]),
        ),
        names: Object.fromEntries(ids.map((id, i) => [id, `Step ${i + 1}`])),
      }),
    );
    return writes;
  }, TASKS);
  for (const [key, value] of writes) await writeKey(page, key, value);
  // Not through openApp: its init script would clear the diagram saved above.
  const reopened = await page.context().newPage();
  await page.close();
  await reopened.goto('/');
  await expect(reopened.locator('.djs-element[data-element-id="ut_7"]').first()).toBeVisible();
  await reopened.selectOption('#model-float', 'mock');
  await reopened.request.get(`${mockBase}/__count?reset=1`);
  return reopened;
}

test('"update all forms" over the per-call cap runs 2 batches, changes every form and undoes in one step', async ({ page: first }) => {
  const page = await withSevenForms(first);
  expect(await storedRequired(page)).toEqual(Array(TASKS).fill(false));

  const before = await chatLength(page);
  await send(page, 'perbarui semua form nya mock-form-all-require');
  await waitAssistant(page, before);

  const { counts } = await mockCounts(page);
  expect(counts).toEqual({ route: 1, formEdit: 2 });
  expect(await storedRequired(page)).toEqual(Array(TASKS).fill(true));
  const reply = await lastReply(page);
  expect(reply).not.toContain('too many');
  expect(reply).not.toContain('Not changed');

  // One restore point for the whole request: one Undo takes all seven forms back.
  await page.getByRole('button', { name: 'Show Properties Panel' }).click();
  await page.getByTestId('forms-tab-form').click();
  await page.getByRole('button', { name: 'Undo last AI forms' }).click();
  await expect.poll(() => storedRequired(page)).toEqual(Array(TASKS).fill(false));
  await expect(page.getByRole('button', { name: 'Undo last AI forms' })).toHaveCount(0);
});
