import { expect, test, type APIRequestContext } from '@playwright/test';
import { MOCK_BASE_URL, importCoverage, openApp, submit } from './helpers';

const MOCK = MOCK_BASE_URL.replace(/\/v1$/, '');

interface Count {
  total: number;
  counts: Record<string, number>;
  sequence: string[];
}

// `reset` returns the counts and clears them, so the next read starts at zero.
async function count(request: APIRequestContext, reset = false): Promise<Count> {
  const response = await request.get(`${MOCK}/__count${reset ? '?reset=1' : ''}`);
  return response.json();
}

async function ask(request: APIRequestContext, messages: { role: string; content: string }[], system: string) {
  const response = await request.post(`${MOCK}/v1/chat/completions`, {
    data: { messages: [{ role: 'system', content: system }, ...messages] },
  });
  return response.text();
}

const STATE = JSON.stringify({
  elements: [{ id: 'task_a', type: 'bpmn:UserTask', name: 'Task A' }],
  flows: [],
  process: { id: 'p', name: 'P', kind: 'process' },
});
const turn = (request: string) => `[STATE]\n${STATE}\n\n[REQ]\n${request}`;
const OPS_SYSTEM = 'Return a small JSON edit plan.';

test('the mock picks the branch from the last user message', async ({ request }) => {
  const multi = [
    { role: 'user', content: turn('Notify Legal') },
    { role: 'assistant', content: '{"ops":[]}' },
    { role: 'user', content: turn('Something the mock has no branch for') },
  ];
  // Last message wins: the earlier "Notify Legal" request no longer matches.
  expect(await ask(request, multi, OPS_SYSTEM)).toContain('needsFullGraph');
  expect(await ask(request, multi.slice(0, 1), OPS_SYSTEM)).toContain('task_notify_legal');
  // A follow-up turn with no [REQ] of its own still answers the first turn.
  const followUp = [multi[0], multi[1], { role: 'user', content: 'Your last response was invalid.' }];
  expect(await ask(request, followUp, OPS_SYSTEM)).toContain('task_notify_legal');
});

test('/__count tells how many model calls an edit cost and resets on request', async ({ page, request }) => {
  await openApp(page);
  await importCoverage(page);

  await count(request, true);
  await submit(page, 'Explain the timer.');
  const question = await count(request, true);
  expect(question.counts).toEqual({ classify: 1, explain: 1 });
  expect(question.sequence).toEqual(['classify', 'explain']);

  await submit(page, 'Notify Legal after the first task');
  const edit = await count(request, true);
  // A short edit with no edit verb takes the small "is this request concrete?" check and the intent check first.
  // The mock gives the first task two outgoing flows, so the app sends one follow-up edit.
  expect(edit.counts).toEqual({ classify: 1, concrete: 1, ops: 2 });
  expect(edit.total).toBe(4);

  expect((await count(request)).total).toBe(0);
});

test('a request to another worker namespace does not change this worker count', async ({ request }) => {
  await count(request, true);
  const other = MOCK.replace(/\/w\d+$/, '/w9999');
  await request.post(`${other}/v1/chat/completions`, {
    data: { messages: [{ role: 'system', content: OPS_SYSTEM }, { role: 'user', content: turn('Notify Legal') }] },
  });
  expect((await count(request)).total).toBe(0);
  expect((await (await request.get(`${other}/__count?reset=1`)).json()).total).toBe(1);
});
