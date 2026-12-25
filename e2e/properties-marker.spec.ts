import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { chatLength, exportAs, openApp, send, submit, waitAssistant } from './helpers';
import { storedEval } from './storage';

// The placeholder marker (`bpmnStudio.placeholder`) is an extension property the app writes on a step it filled.
// It stays in the diagram and the export, but the properties panel does not list it.
const MARKER = 'bpmnStudio.placeholder';

type Stored = { target?: string; elements: { id: string; name: string }[] };

const storedGraph = (page: Page): Promise<Stored> =>
  storedEval(page, (store) => JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph);

const engine = (page: Page) => page.getByLabel('Engine', { exact: true });

async function exportXml(page: Page): Promise<string> {
  const download = page.waitForEvent('download');
  await exportAs(page, 'BPMN');
  return readFile((await (await download).path()) as string, 'utf8');
}

// A generated diagram on one engine, with a service task ('Notify Legal') the app filled with a placeholder.
async function withPlaceholder(page: Page, target: 'c7' | 'c8') {
  await openApp(page);
  await submit(page, 'Make a simple approval process');
  await expect.poll(async () => (await storedGraph(page).catch(() => null))?.elements?.length).toBe(3);
  await engine(page).selectOption(target);
  await expect.poll(async () => (await storedGraph(page)).target).toBe(target);
  const length = await chatLength(page);
  await send(page, "Add a service task named 'Notify Legal' after 'Work' and connect it.");
  await page.getByRole('dialog').getByRole('button', { name: 'Apply change' }).click();
  await waitAssistant(page, length);
  await expect.poll(async () => (await storedGraph(page)).elements.some((e) => e.name === 'Notify Legal')).toBe(true);
  await expect(page.getByTestId('placeholder-summary')).toContainText('1 step uses a placeholder');
}

// The Extension properties group of the selected step, opened.
async function extensionGroup(page: Page) {
  await page.getByRole('button', { name: 'Show Properties Panel' }).click();
  await page.locator('.djs-element[data-element-id="task_notify_legal"]').first().click();
  const header = page.locator('.bio-properties-panel-group-header', { hasText: 'Extension properties' }).first();
  await expect(header).toBeVisible();
  await header.click();
  return header;
}

for (const target of ['c7', 'c8'] as const) {
  test(`${target}: the panel does not list the placeholder marker, and the export keeps it`, async ({ page }) => {
    await withPlaceholder(page, target);
    const header = await extensionGroup(page);
    const group = page.locator('.bio-properties-panel-group', { has: header });
    await expect(group.locator('.bio-properties-panel-collapsible-entry')).toHaveCount(0);
    await expect(group).not.toContainText(MARKER);
    await expect(page.locator('.bio-properties-panel-container')).not.toContainText(MARKER);
    expect(await exportXml(page)).toContain(MARKER);
  });

  test(`${target}: Add appends next to a hidden marker, and the new row is the one edited`, async ({ page }) => {
    await withPlaceholder(page, target);
    const header = await extensionGroup(page);
    const group = page.locator('.bio-properties-panel-group', { has: header });
    await header.locator('.bio-properties-panel-add-entry').click();
    const rows = group.locator('.bio-properties-panel-collapsible-entry');
    await expect(rows).toHaveCount(1);
    const name = group.getByLabel('Name', { exact: true });
    await name.fill('legal.team');
    await name.blur();
    await page.waitForTimeout(400);
    await header.locator('.bio-properties-panel-add-entry').click();
    await expect(rows).toHaveCount(2);

    const xml = await exportXml(page);
    expect(xml).toContain('name="legal.team"');
    expect(xml).toContain(MARKER);
    // The marker was not overwritten or duplicated by the edit: the step still has exactly one. (The process
    // and, on Camunda 8, the user task 'Work' carry their own.)
    const step = xml.slice(xml.indexOf('<bpmn:serviceTask id="task_notify_legal"'), xml.indexOf('</bpmn:serviceTask>'));
    expect(step.split(`name="${MARKER}"`)).toHaveLength(2);
  });
}

test('placeholders, marker included, still leave with the engine', async ({ page }) => {
  await withPlaceholder(page, 'c8');
  await engine(page).selectOption('none');
  await expect.poll(async () => (await storedGraph(page)).target).toBeUndefined();
  const xml = await exportXml(page);
  expect(xml).not.toContain(MARKER);
  expect(xml).not.toContain('zeebe:');
});
