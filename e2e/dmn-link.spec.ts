import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { exportAs, openApp } from './helpers';
import { storedEval } from './storage';

// The link between a Business Rule Task and a decision: picked in the Decision tab of the Properties card, written for
// the diagram's engine (Camunda 7 attributes, Camunda 8 element, a neutral attribute with no engine), converted when the
// engine changes, and flagged (not rewritten) when the decision's id changes.
// Run with `E2E_PORT=5293 MOCK_LLM_PORT=4493 bunx playwright test e2e/dmn-link.spec.ts`.

const PROCESS = path.resolve('e2e/fixtures/business-rule.bpmn');
const DECISIONS = path.resolve('src/lib/fixtures/dmn/full.dmn'); // decisions "Risk" (Decision_risk) and "Label"
const TASK = '.djs-element[data-element-id="CheckRisk"]';

const engine = (page: Page) => page.getByLabel('Engine', { exact: true });

async function exportBpmn(page: Page): Promise<string> {
  const download = page.waitForEvent('download');
  await exportAs(page, 'BPMN');
  return readFile((await (await download).path()) as string, 'utf8');
}

/** The process with its Business Rule Task, the decisions of the Risk file next to it, the task selected. */
async function start(page: Page, options: { decisions?: boolean } = {}) {
  await openApp(page);
  await page.setInputFiles('input[type=file]', PROCESS);
  await expect(page.locator(TASK)).toBeVisible();
  if (options.decisions !== false) {
    await page.setInputFiles('input[type=file]', DECISIONS);
    await expect(page.getByTestId('dmn-workspace')).toBeVisible();
    await page.getByTestId('dmn-back').click();
    await expect(page.getByTestId('dmn-workspace')).toBeHidden();
  }
  await page.getByRole('button', { name: 'Show Properties Panel' }).click();
  await selectTask(page);
}

// Leaves the Decision tab of the task showing. A click on the selected task clears the selection, so the task is
// clicked only when its tab is not there, and then after a click on the empty canvas.
async function selectTask(page: Page) {
  const pane = page.getByTestId('decision-tab');
  await page.waitForTimeout(300);
  if (!(await pane.isVisible())) {
    await page.mouse.click(1000, 780);
    await page.locator(TASK).click();
    await page.getByTestId('forms-tab-decision').click();
  }
  await expect(page.getByTestId('decision-tab')).toHaveAttribute('data-task', 'CheckRisk');
}

for (const [target, label] of [
  ['none', 'no engine'],
  ['c7', 'Camunda 7'],
  ['c8', 'Camunda 8'],
] as const) {
  test(`${label}: the picked decision is written the way the engine reads it`, async ({ page }) => {
    await start(page);
    if (target !== 'none') {
      await engine(page).selectOption(target);
      await expect(engine(page)).toHaveValue(target);
    }
    await selectTask(page);
    await expect(page.getByTestId('decision-select')).toHaveValue('');

    await page.getByTestId('decision-select').selectOption('Decision_risk');
    await expect(page.getByTestId('decision-select')).toHaveValue('Decision_risk');
    if (target !== 'none') await expect(page.getByTestId('decision-result')).toHaveValue('risk');
    if (target === 'c7') await expect(page.getByTestId('decision-mapping')).toHaveValue('singleEntry');
    else await expect(page.getByTestId('decision-mapping')).toHaveCount(0);

    const xml = await exportBpmn(page);
    const task = xml.match(/<bpmn:businessRuleTask[\s\S]*?(?:<\/bpmn:businessRuleTask>|\/>)/)?.[0] ?? '';
    expect(task).toContain('id="CheckRisk"');
    if (target === 'none') {
      expect(task).toContain('studio:decisionRef="Decision_risk"');
      expect(xml).not.toMatch(/camunda:decisionRef|zeebe:calledDecision/);
    } else if (target === 'c7') {
      expect(task).toContain('camunda:decisionRef="Decision_risk"');
      expect(task).toContain('camunda:resultVariable="risk"');
      expect(task).toContain('camunda:mapDecisionResult="singleEntry"');
      expect(xml).not.toMatch(/studio:decisionRef|zeebe:calledDecision/);
    } else {
      expect(task).toMatch(/<zeebe:calledDecision[^>]*decisionId="Decision_risk"/);
      expect(task).toMatch(/<zeebe:calledDecision[^>]*resultVariable="risk"/);
      expect(xml).not.toMatch(/studio:decisionRef|camunda:decisionRef/);
    }
  });
}

const storedDecisions = (page: Page) =>
  storedEval(page, (store) => {
    const key = Object.keys(store).find((k) => k.startsWith('bpmn-studio.dmn.v1'));
    return key ? (JSON.parse((store[key] ?? null) as string) as { target: string; xml: string }) : null;
  });

async function linkInPlainBpmn(page: Page) {
  await start(page);
  await page.getByTestId('decision-select').selectOption('Decision_risk');
  await expect(page.getByTestId('decision-select')).toHaveValue('Decision_risk');
  expect(await exportBpmn(page)).toContain('studio:decisionRef="Decision_risk"');
}

test('none to Camunda 8 converts the link; going back to none is refused and names the task', async ({ page }) => {
  await linkInPlainBpmn(page);

  await engine(page).selectOption('c8');
  await expect(engine(page)).toHaveValue('c8');
  const xml = await exportBpmn(page);
  expect(xml).toMatch(/<zeebe:calledDecision[^>]*decisionId="Decision_risk"/);
  expect(xml).not.toContain('studio:decisionRef');
  await selectTask(page);
  await expect(page.getByTestId('decision-select')).toHaveValue('Decision_risk');
  await expect(page.getByTestId('decision-result')).toHaveValue('risk');
  expect((await storedDecisions(page))?.target).toBe('c8');

  // Plain BPMN would drop the result variable: the change is refused, in words about the task.
  await engine(page).selectOption('none');
  await expect(page.getByTestId('engine-target-blocked')).toContainText('Check risk');
  await expect(engine(page)).toHaveValue('c8');
  expect(await exportBpmn(page)).toMatch(/<zeebe:calledDecision[^>]*decisionId="Decision_risk"/);
});

test('none to Camunda 7 converts the link, and the decisions follow with their history time to live', async ({ page }) => {
  await linkInPlainBpmn(page);

  await engine(page).selectOption('c7');
  await expect(engine(page)).toHaveValue('c7');
  const xml = await exportBpmn(page);
  expect(xml).toContain('camunda:decisionRef="Decision_risk"');
  expect(xml).toContain('camunda:resultVariable="risk"');
  expect(xml).not.toMatch(/zeebe:calledDecision|studio:decisionRef/);
  await expect.poll(async () => (await storedDecisions(page))?.target).toBe('c7');

  // The exported decisions are written for Camunda 7: the engine asks for a history time to live.
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Export DMN' }).click();
  const dmn = await readFile((await (await download).path()) as string, 'utf8');
  expect(dmn).toContain('camunda:historyTimeToLive=');
});

test('a task with no decisions around offers a new one: it is made, linked and opened', async ({ page }) => {
  await start(page, { decisions: false });
  await expect(page.getByTestId('decision-empty')).toBeVisible();

  await page.getByTestId('decision-new').click();
  await expect(page.getByTestId('dmn-workspace')).toBeVisible();
  // The new table is named after the task.
  await expect(page.getByTestId('dmn-info')).toContainText('Check risk');
  await page.getByTestId('dmn-back').click();
  await selectTask(page);

  const select = page.getByTestId('decision-select');
  await expect(select.locator('option:checked')).toHaveText('Check risk');
  const id = await select.inputValue();
  expect(id).toMatch(/^Decision_/);
  expect(await exportBpmn(page)).toContain(`studio:decisionRef="${id}"`);
});

test('"Open in Decisions" opens the workspace on the linked decision', async ({ page }) => {
  await start(page);
  await page.getByTestId('decision-select').selectOption('Decision_risk');
  await page.getByTestId('decision-open').click();
  await expect(page.getByTestId('dmn-workspace')).toBeVisible();
  await expect(page.getByTestId('dmn-id')).toHaveText('Decision_risk');
  await expect(page.getByTestId('dmn-used-by')).toContainText('Check risk');
});

test('a changed decision id asks first, and the task then shows a missing decision (the link is not rewritten)', async ({ page }) => {
  await start(page);
  await page.getByTestId('decision-select').selectOption('Decision_risk');
  await expect(page.getByTestId('decision-select')).toHaveValue('Decision_risk');
  await expect(page.getByTestId('decision-dangling')).toHaveCount(0);
  await page.getByTestId('decision-open').click();
  await expect(page.getByTestId('dmn-id')).toHaveText('Decision_risk');

  // Cancel leaves everything as it was.
  await page.getByTestId('dmn-id-edit').click();
  await page.getByTestId('dmn-id-input').fill('Decision_score');
  await page.getByTestId('dmn-id-save').click();
  await expect(page.getByTestId('dmn-id-confirm')).toContainText('Check risk');
  await page.getByTestId('dmn-id-confirm').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByTestId('dmn-id-confirm')).toHaveCount(0);
  await expect(page.getByTestId('dmn-id-input')).toHaveValue('Decision_score');

  // Confirm changes it.
  await page.getByTestId('dmn-id-save').click();
  await page.getByTestId('dmn-id-confirm-yes').click();
  await expect(page.getByTestId('dmn-id')).toHaveText('Decision_score');
  await expect
    .poll(() =>
      storedEval(page, (store) => {
        const key = Object.keys(store).find((k) => k.startsWith('bpmn-studio.dmn.v1'));
        return key ? (JSON.parse((store[key] ?? null) as string).xml as string).includes('Decision_score') : false;
      }),
    )
    .toBe(true);

  await page.getByTestId('dmn-back').click();
  await selectTask(page);
  await expect(page.getByTestId('decision-dangling')).toContainText('Decision_risk');
  await expect(page.getByTestId('decision-select').locator('option:checked')).toContainText('Decision_risk');
  // No rewrite across documents: the task still points at the old id.
  expect(await exportBpmn(page)).toContain('studio:decisionRef="Decision_risk"');
});
