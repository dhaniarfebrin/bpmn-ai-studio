import path from 'node:path';
import { readFileSync } from 'node:fs';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { MOCK_BASE_URL, chatLength, openApp, waitAssistant } from './helpers';
import { storedEval } from './storage';

// PRIORITY and OUTPUT ORDER rank the matches by the values of an output. The model writes those values, a table that
// lacks them is flagged, a first reply without them costs one correction call, and dmn-js edits them for a string
// output. Run with `E2E_PORT=5295 MOCK_LLM_PORT=4495 bunx playwright test e2e/dmn-ranking.spec.ts`.

const DMN = path.resolve('src/lib/fixtures/dmn/full.dmn');
const MOCK = MOCK_BASE_URL.replace(/\/v1$/, '');
const PRIORITY_NO_VALUES = readFileSync(DMN, 'utf8').replace('hitPolicy="FIRST"', 'hitPolicy="PRIORITY"');

const composer = (page: Page) => page.locator('.assistant-composer textarea');
const engine = (page: Page) => page.getByLabel('Engine', { exact: true });
const stored = (page: Page) =>
  storedEval(page, (store) => {
    const key = Object.keys(store).find((k) => k.startsWith('bpmn-studio.dmn.v1'));
    return key ? (JSON.parse((store[key] ?? null) as string).xml as string) : '';
  });

async function sequence(request: APIRequestContext, reset = false): Promise<string[]> {
  return ((await (await request.get(`${MOCK}/__count${reset ? '?reset=1' : ''}`)).json()) as { sequence: string[] }).sequence;
}

async function ask(page: Page, text: string) {
  const before = await chatLength(page);
  await composer(page).fill(text);
  await composer(page).press('Enter');
  await waitAssistant(page, before);
}

/** The decisions of full.dmn imported, the Risk table showing, the Assistant open. */
async function openRisk(page: Page, file: string | { name: string; mimeType: string; buffer: Buffer } = DMN) {
  await openApp(page);
  await page.setInputFiles('input[type=file]', file);
  await expect(page.getByTestId('dmn-host')).toHaveAttribute('data-status', 'ready');
  await page.getByTestId('dmn-view-decision').click();
  await expect(page.locator('th[data-col-id]').first()).toBeVisible();
  if (!(await composer(page).isVisible())) await page.getByTestId('assistant-rail').getByRole('button').first().click();
  await expect(composer(page)).toBeVisible();
}

test('Camunda 8: a PRIORITY table without values gets one correction call, and ends with its values and no warning', async ({ page, request }) => {
  await openApp(page);
  await engine(page).selectOption('c8');
  await expect(engine(page)).toHaveValue('c8');
  await page.setInputFiles('input[type=file]', DMN);
  await expect(page.getByTestId('dmn-host')).toHaveAttribute('data-status', 'ready');
  await page.getByTestId('dmn-view-decision').click();
  if (!(await composer(page).isVisible())) await page.getByTestId('assistant-rail').getByRole('button').first().click();
  await sequence(request, true);

  await ask(page, 'add a decision table called "Risk level" mock-dmn-priority');

  expect(await sequence(request, true)).toEqual(['route', 'dmn', 'dmn']);
  const xml = await stored(page);
  expect(xml).toMatch(/<(?:dmn:)?outputValues[^>]*>\s*<(?:dmn:)?text>"high","mid","low"<\/(?:dmn:)?text>/);
  expect(xml).toContain('hitPolicy="PRIORITY"');
  await expect(page.getByTestId('dmn-issues-chip')).toHaveCount(0);
});

test('a PRIORITY table with no output values is flagged in the issue menu', async ({ page }) => {
  await openRisk(page, { name: 'priority.dmn', mimeType: 'application/xml', buffer: Buffer.from(PRIORITY_NO_VALUES) });
  await page.getByTestId('dmn-issues-chip').click();
  await expect(page.getByRole('group', { name: /issues|problems/i })).toContainText('no output lists its values in rank order');
});

test('the header of a string output edits its predefined values, and they are written as outputValues', async ({ page }) => {
  await openRisk(page);
  // A double click on the header opens the edit menu; the edit button is for the keyboard.
  await page.locator('th.output-cell').first().dblclick();
  const input = page.getByPlaceholder('"value", "value", ...');
  await expect(input).toBeVisible();
  await input.fill('"high","medium","low"');
  await input.press('Enter');
  await expect(page.locator('th.output-cell .output-variable').first()).toHaveText('"high","medium","low"');
  await expect.poll(async () => await stored(page)).toMatch(/<(?:dmn:)?outputValues[^>]*>\s*<(?:dmn:)?text>"high","medium","low"<\/(?:dmn:)?text>/);
});

test('the ranking warning reads in Indonesian', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Open settings' }).click();
  await page.getByRole('tab', { name: 'General' }).click();
  await page.getByLabel('Language / Bahasa').selectOption('id');
  await page.keyboard.press('Escape');
  await page.setInputFiles('input[type=file]', { name: 'priority.dmn', mimeType: 'application/xml', buffer: Buffer.from(PRIORITY_NO_VALUES) });
  await expect(page.getByTestId('dmn-host')).toHaveAttribute('data-status', 'ready');
  await page.getByTestId('dmn-issues-chip').click();
  await expect(page.locator('.dm-issue')).toContainText('tidak ada output yang mencantumkan nilainya menurut peringkat');
});
