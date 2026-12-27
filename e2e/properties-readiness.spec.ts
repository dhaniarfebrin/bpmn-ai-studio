import { expect, test, type Page } from '@playwright/test';
import { chatLength, openApp, send, submit, waitAssistant } from './helpers';
import { storedEval } from './storage';

// Live engine readiness: the placeholder summary follows the canvas, not only the stored graph.

type Stored = { target?: string; elements: { id: string; name: string }[] };

const storedGraph = (page: Page): Promise<Stored> =>
  storedEval(page, (store) => JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph);

async function generate(page: Page) {
  await submit(page, 'Make a simple approval process');
  await expect.poll(async () => (await storedGraph(page).catch(() => null))?.elements?.length).toBe(3);
}

// The mock adds a service task 'Notify Legal' after the first task; it is a structural edit, so it asks first.
async function addServiceTask(page: Page) {
  const length = await chatLength(page);
  await send(page, "Add a service task named 'Notify Legal' after 'Work' and connect it.");
  await page.getByRole('dialog').getByRole('button', { name: 'Apply change' }).click();
  await waitAssistant(page, length);
  await expect.poll(async () => (await storedGraph(page)).elements.some((e) => e.name === 'Notify Legal')).toBe(true);
}

test('replacing a placeholder in the panel clears the placeholder summary without another AI edit', async ({ page }) => {
  await openApp(page);
  await generate(page);
  await page.getByLabel('Engine', { exact: true }).selectOption('c8');
  await expect.poll(async () => (await storedGraph(page)).target).toBe('c8');
  await addServiceTask(page);
  const summary = page.getByTestId('placeholder-summary');
  await expect(summary).toContainText('1 step uses a placeholder');

  await page.getByRole('button', { name: 'Show Properties Panel' }).click();
  await page.locator('.djs-element[data-element-id="task_notify_legal"]').first().click();
  const jobType = page.getByLabel('Job type', { exact: true }).first();
  if (!(await jobType.isVisible())) await page.locator('.bio-properties-panel-group-header', { hasText: 'Task definition' }).first().click();
  await expect(jobType).toHaveValue('placeholder');
  await jobType.fill('send-legal-notice');
  await jobType.blur();

  // No AI edit and no patch: the canvas alone says the step is no longer a placeholder.
  await expect(summary).toHaveCount(0, { timeout: 3_000 });
});
