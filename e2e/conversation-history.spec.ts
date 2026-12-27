import { expect, test, type Page } from '@playwright/test';
import { importCoverage, openApp, submit } from './helpers';
import { storedEval } from './storage';

const storedChat = (page: Page) =>
  storedEval(page, (store) => JSON.parse(store['bpmn-studio.chat.v1'] || '[]'));

// "add that" means nothing without the answer before it. The mock names the new task after
// the explain answer only when that answer is in the [HISTORY] block of the edit call.
test('an explain answer reaches the next edit, so "add that" can refer to it', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);
  const editBodies: string[] = [];
  page.on('request', (request) => {
    const body = request.postData() ?? '';
    if (request.url().endsWith('/chat/completions') && body.includes('small JSON edit plan')) {
      editBodies.push(body);
    }
  });

  await submit(page, 'Explain the timer.');
  await submit(page, 'add that');

  await expect
    .poll(async () =>
      storedEval(page, (store) => {
        const graph = JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph;
        return graph.elements.map((element: { name: string }) => element.name);
      }),
    )
    .toContain('Wait for PT1H');
  // The edit, then the follow-up for the step the mock leaves with two outgoing flows.
  expect(editBodies).toHaveLength(2);
  expect(editBodies[0]).toContain('User: Explain the timer.');
  expect(editBodies[0]).toContain('Assistant: The timer waits for PT1H');

  // The reader sees the description plus the change line; the model is told what happened.
  const reply = (await storedChat(page)).at(-1);
  expect(reply.payload).toMatch(/^Applied\. Changed: /);
  expect(reply.display).toContain('Added a task for the timer wait.');
  expect(reply.display).not.toMatch(/^Applied\./);
});
