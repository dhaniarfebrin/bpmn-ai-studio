import { expect, test, type APIRequestContext } from '@playwright/test';
import { MOCK_BASE_URL, openApp, submit } from './helpers';
import { storedEval } from './storage';

const MOCK = MOCK_BASE_URL.replace(/\/v1$/, '');

async function counts(request: APIRequestContext, reset = false): Promise<Record<string, number>> {
  const response = await request.get(`${MOCK}/__count${reset ? '?reset=1' : ''}`);
  return (await response.json()).counts;
}

const picks = (page: import('@playwright/test').Page) => page.getByRole('group', { name: 'Pick one to continue' });
const storedGraph = (page: import('@playwright/test').Page) =>
  storedEval(page, (store) => (store['bpmn-studio.richGraph.v2'] ?? null));

test('a short first prompt that names no subject asks with four picks and draws nothing', async ({ page, request }) => {
  await openApp(page);
  await counts(request, true);
  await submit(page, 'bikinin yang bagus mock-nosubject');
  await expect(picks(page).getByRole('button')).toHaveCount(4);
  await expect(page.getByText('What should the diagram be about?')).toBeVisible();
  const seen = await counts(request);
  expect(seen.subject).toBe(1);
  expect(seen.analyze ?? 0).toBe(0);
  expect(await storedGraph(page)).toBeNull();
});

test('a short first prompt with a subject still draws after one subject check', async ({ page, request }) => {
  await openApp(page);
  await counts(request, true);
  await submit(page, 'leave request');
  await expect(picks(page)).toHaveCount(0);
  const seen = await counts(request);
  expect(seen.subject).toBe(1);
  expect(seen.analyze).toBe(1);
  expect(await storedGraph(page)).not.toBeNull();
});

test('a failing subject check never blocks the diagram', async ({ page, request }) => {
  await openApp(page);
  await counts(request, true);
  await submit(page, 'mock-subject-fail mock-nosubject');
  await expect(picks(page)).toHaveCount(0);
  const seen = await counts(request);
  expect(seen.analyze).toBe(1);
  expect(await storedGraph(page)).not.toBeNull();
});
