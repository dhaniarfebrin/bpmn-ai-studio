import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { MOCK_BASE_URL, chatLength, importCoverage, openApp, submit, waitAssistant } from './helpers';
import { storedEval } from './storage';

const MOCK = MOCK_BASE_URL.replace(/\/v1$/, '');

async function counts(request: APIRequestContext, reset = false): Promise<Record<string, number>> {
  const response = await request.get(`${MOCK}/__count${reset ? '?reset=1' : ''}`);
  return (await response.json()).counts;
}

const picks = (page: Page) => page.getByRole('group', { name: 'Pick one to continue' });
const question = (page: Page) => page.getByText('What should change in this diagram?');
const storedGraph = (page: Page) => storedEval(page, (store) => (store['bpmn-studio.richGraph.v2'] ?? null));
const elementIds = (page: Page) =>
  storedEval(page, (store) => JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph.elements.map((e: { id: string }) => e.id));
const shape = (page: Page, id: string) => page.locator(`.djs-element[data-element-id="${id}"]`).first();

test('a short vague prompt on a diagram asks what to change with four picks and edits nothing', async ({ page, request }) => {
  await openApp(page);
  await importCoverage(page);
  const before = await storedGraph(page);
  await counts(request, true);
  await submit(page, 'bikin diagram aja mock-vague');
  await expect(picks(page).getByRole('button')).toHaveCount(4);
  await expect(question(page)).toBeVisible();
  const seen = await counts(request);
  expect(seen.concrete).toBe(1);
  expect(seen.ops ?? 0).toBe(0);
  expect(seen.edit ?? 0).toBe(0);
  expect(await storedGraph(page)).toEqual(before);
});

test('a concrete short prompt still edits after one check', async ({ page, request }) => {
  await openApp(page);
  await importCoverage(page);
  await counts(request, true);
  await submit(page, 'Notify Legal');
  await expect(picks(page)).toHaveCount(0);
  expect((await counts(request)).concrete).toBe(1);
  expect(await elementIds(page)).toContain('task_notify_legal');
});

test('a failing check never blocks the edit', async ({ page, request }) => {
  await openApp(page);
  await importCoverage(page);
  await counts(request, true);
  await submit(page, 'Notify Legal mock-vague mock-concrete-fail');
  await expect(picks(page)).toHaveCount(0);
  expect(await elementIds(page)).toContain('task_notify_legal');
});

test('a prompt with a selection skips the check', async ({ page, request }) => {
  await openApp(page);
  await importCoverage(page);
  await shape(page, 'send').click();
  await expect(page.getByTestId('selection-chips').getByText('Send notice')).toBeVisible();
  await counts(request, true);
  const before = await chatLength(page);
  const input = page.locator('.assistant-composer textarea');
  await input.fill('Notify Legal mock-vague');
  await input.press('Enter');
  await waitAssistant(page, before);
  expect((await counts(request)).concrete ?? 0).toBe(0);
  await expect(picks(page)).toHaveCount(0);
  expect(await elementIds(page)).toContain('task_notify_legal');
});

test('clicking a pick runs it without a second vague question', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);
  await submit(page, 'bikin diagram aja mock-vague');
  await expect(picks(page).getByRole('button')).toHaveCount(4);
  const before = await chatLength(page);
  await picks(page).getByRole('button').first().click();
  await waitAssistant(page, before);
  await expect(question(page)).toHaveCount(1);
});
