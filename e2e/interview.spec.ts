import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { MOCK_BASE_URL, openApp, submit } from './helpers';
import { storedEval } from './storage';

const MOCK = MOCK_BASE_URL.replace(/\/v1$/, '');

async function counts(request: APIRequestContext, reset = false): Promise<Record<string, number>> {
  const response = await request.get(`${MOCK}/__count${reset ? '?reset=1' : ''}`);
  return (await response.json()).counts;
}

const picks = (page: Page) => page.getByRole('group', { name: 'Pick one to continue' });
const storedGraph = (page: Page) => storedEval(page, (store) => JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null')?.graph ?? null);

async function pick(page: Page, name: string) {
  const before = await storedEval(page, (store) => JSON.parse(store['bpmn-studio.chat.v1'] || '[]').length);
  await picks(page).getByRole('button', { name, exact: true }).click();
  await expect
    .poll(
      async () => {
        const { length, last } = await storedEval(page, (store) => {
          const chat = JSON.parse(store['bpmn-studio.chat.v1'] || '[]');
          return { length: chat.length as number, last: chat[chat.length - 1]?.role as string | undefined };
        });
        return length > before + 1 && last === 'assistant';
      },
      { timeout: 20_000 },
    )
    .toBe(true);
}

test('an interview grows a diagram one answer at a time, with no router or classifier call', async ({ page, request }) => {
  await openApp(page);
  await counts(request, true);

  await page.getByTestId('interview-start').click();
  await expect(page.getByText('What process do you want to map?')).toBeVisible();

  await submit(page, 'Leave request');
  await expect(page.getByText('Mock question for start?')).toBeVisible();
  expect(await storedGraph(page)).toBeNull();

  await pick(page, 'Mock start A');
  await expect(page.getByText('Mock question for first?')).toBeVisible();
  expect((await storedGraph(page)).elements.length).toBeGreaterThan(1);

  await pick(page, 'Mock first A');
  await expect(page.getByText('Mock question for next?')).toBeVisible();
  await expect(picks(page).getByRole('button', { name: 'No more steps' })).toBeVisible();

  await pick(page, 'No more steps');
  await expect(page.getByText('Mock question for decider?')).toBeVisible();

  await pick(page, 'No decision here');
  await expect(page.getByText('Mock question for end?')).toBeVisible();

  await pick(page, 'Mock end A');
  await expect(page.getByText('The interview is done', { exact: false })).toBeVisible();

  const graph = await storedGraph(page);
  const names = graph.elements.map((e: { name?: string }) => e.name);
  expect(names).toContain('Mock first A');
  const seen = await counts(request);
  expect(seen.subject ?? 0).toBe(0);
  expect(seen.classify ?? 0).toBe(0);
  expect(seen.route ?? 0).toBe(0);
  expect(seen.analyze).toBe(1);
});

test('a typed stop word ends the interview with a summary', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('interview-start').click();
  await submit(page, 'Leave request');
  await submit(page, 'Employee submits');
  await submit(page, 'enough');
  await expect(page.getByText('Interview stopped', { exact: false }).or(page.getByText('The interview is done'))).toBeVisible();
});
