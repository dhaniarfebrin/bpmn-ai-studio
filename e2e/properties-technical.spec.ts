import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers';

const FIXTURES = 'src/lib/fixtures/camunda';

// Imports a hand-written Camunda diagram (its engine is read from the file) and selects one element.
async function openElement(page: Page, fixture: string, elementId: string) {
  await openApp(page);
  await page.setInputFiles('input[type=file]', path.resolve(FIXTURES, fixture));
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await page.getByRole('button', { name: 'Show Properties Panel' }).click();
  // The panel opening moves the canvas, so a click can miss: click again until the panel shows this element.
  await expect(async () => {
    await page.locator(`.djs-element[data-element-id="${elementId}"] .djs-hit`).first().click({ force: true });
    await expect(page.locator('[data-entry-id="id"] input').first()).toHaveValue(elementId, { timeout: 1000 });
  }).toPass({ timeout: 15_000 });
}

const group = (page: Page, id: string) => page.locator(`[data-group-id="group-${id}"]`);

test.describe('E1 panel config', () => {
  test('Camunda 8: Task definition has a tooltip, is open, and Job type shows its help text', async ({ page }) => {
    await openElement(page, 'c8/business-rule-called-decision.bpmn', 'ServiceTask_1');
    const taskDefinition = group(page, 'taskDefinition');
    await expect(taskDefinition.locator('.bio-properties-panel-group-entries.open')).toBeVisible();
    const groupTooltip = taskDefinition.locator('.bio-properties-panel-group-header-title .bio-properties-panel-tooltip-wrapper');
    await expect(groupTooltip).toBeVisible();
    await expect(taskDefinition.locator('[data-entry-id="taskDefinitionType"] .bio-properties-panel-description')).toContainText(
      'Names the job worker',
    );
    await groupTooltip.hover();
    await expect(page.locator('.bio-properties-panel-tooltip')).toContainText('job');
  });

  test('Camunda 7: User assignment and Implementation start open, assignee shows its help text', async ({ page }) => {
    await openElement(page, 'c7/handwritten-events-listeners-data.bpmn', 'Review_1');
    const assignment = group(page, 'CamundaPlatform__UserAssignment');
    await expect(assignment.locator('.bio-properties-panel-group-entries.open')).toBeVisible();
    await expect(assignment.getByLabel('Assignee', { exact: true })).toBeVisible();
    await expect(assignment.locator('[data-entry-id="assignee"] .bio-properties-panel-description')).toContainText('User id who gets the task');
  });

  test('Camunda 7: an external task opens Implementation and shows the topic help text', async ({ page }) => {
    await openElement(page, 'c7/loan-granting.bpmn', 'Task_1lvjtd4');
    const implementation = group(page, 'CamundaPlatform__Implementation');
    await expect(implementation.locator('.bio-properties-panel-group-entries.open')).toBeVisible();
    await expect(implementation.locator('[data-entry-id="externalTopic"] .bio-properties-panel-description')).toContainText('external worker');
  });

  test('plain BPMN: no engine tooltip and no field help', async ({ page }) => {
    await openApp(page);
    await page.setInputFiles('input[type=file]', path.resolve('e2e/fixtures/coverage-valid.bpmn'));
    await expect(page.locator('.djs-element').first()).toBeVisible();
    await page.getByRole('button', { name: 'Show Properties Panel' }).click();
    await page.locator('.djs-element.djs-shape .djs-hit').first().click({ force: true });
    await expect(group(page, 'general')).toBeVisible();
    await expect(page.locator('.bio-properties-panel-tooltip-wrapper')).toHaveCount(0);
    // The element note keeps its one-line hint on every target (it is what the requirements document prints); no other field has help.
    await expect(page.locator('[data-entry-id]:not([data-entry-id="documentation"]) .bio-properties-panel-description')).toHaveCount(0);
  });
});
