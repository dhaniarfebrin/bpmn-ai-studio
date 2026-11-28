import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { openApp, submit, exportAs } from './helpers';
import { storedEval } from './storage';

// Standard BPMN fields are fields of the graph: documentation, a script, the roots that events point
// to and the default flow of an activity come through an import, an in-place AI edit and an export.
const FIXTURE = path.resolve('e2e/fixtures/standard-fields.bpmn');

type Stored = {
  process: { description?: string };
  messages?: { id: string; name: string }[];
  errors?: { id: string; name: string; code?: string }[];
  elements: { id: string; description?: string; script?: string; scriptFormat?: string; ref?: string; ext?: unknown }[];
  flows: { id: string; default?: boolean }[];
};

const storedGraph = (page: Page): Promise<Stored> =>
  storedEval(page, (store) => JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph);

async function exportXml(page: Page): Promise<string> {
  const download = page.waitForEvent('download');
  await exportAs(page, 'BPMN');
  return readFile((await (await download).path()) as string, 'utf8');
}

test('documentation, script, roots and default flow survive an import, an in-place edit and an export', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', FIXTURE);
  await expect(page.locator('.djs-element[data-element-id="task_review"]').first()).toBeVisible();
  await expect.poll(async () => (await storedGraph(page).catch(() => null))?.messages?.length).toBe(1);

  const imported = await storedGraph(page);
  expect(imported.process.description).toBe('Handles a request.');
  expect(imported.messages).toEqual([{ id: 'Message_1', name: 'Request' }]);
  expect(imported.errors).toEqual([{ id: 'Error_1', name: 'Rejected', code: 'REJ' }]);
  const byId = (id: string) => imported.elements.find((element) => element.id === id);
  expect(byId('task_review')?.description).toBe('Check the request.');
  expect(byId('task_calc')).toMatchObject({ script: 'var total = 1 + 2;', scriptFormat: 'javascript' });
  expect(byId('start_fields')?.ref).toBe('Message_1');
  expect(byId('end_rejected')?.ref).toBe('Error_1');
  expect(imported.flows.filter((flow) => flow.default).map((flow) => flow.id)).toEqual(['flow_ok']);

  // The edit changes one description: it is applied on the canvas where it stands, without a re-layout.
  const shape = page.locator('.djs-element[data-element-id="task_review"]').first();
  const before = await shape.boundingBox();
  await submit(page, 'Document the review step.');
  await expect
    .poll(async () => (await storedGraph(page)).elements.find((element) => element.id === 'task_review')?.description)
    .toBe('Reviewed by two people.');
  const after = await shape.boundingBox();
  expect(after && before && Math.abs(after.x - before.x) + Math.abs(after.y - before.y)).toBeLessThan(5);
  const diagnostics = await storedEval(page, (store) =>
    (JSON.parse(store['bpmn-studio.diagnostics.v1'] || '[]') as { message: string; detail?: string }[])
      .filter((entry) => /Incremental apply fallback|State divergence/.test(entry.message))
      .map((entry) => `${entry.message}: ${entry.detail ?? ''}`),
  );
  expect(diagnostics).toEqual([]);

  const xml = await exportXml(page);
  expect(xml).toContain('<bpmn:documentation>Reviewed by two people.</bpmn:documentation>');
  expect(xml).toContain('<bpmn:documentation>Handles a request.</bpmn:documentation>');
  expect(xml).toContain('<bpmn:message id="Message_1" name="Request"');
  expect(xml).toContain('<bpmn:error id="Error_1" name="Rejected" errorCode="REJ"');
  expect(xml).toContain('messageRef="Message_1"');
  expect(xml).toContain('errorRef="Error_1"');
  expect(xml).toContain('scriptFormat="javascript"');
  expect(xml).toContain('<bpmn:script>var total = 1 + 2;</bpmn:script>');
  expect(xml).toMatch(/<bpmn:userTask id="task_review"[^>]*default="flow_ok"/);
});
