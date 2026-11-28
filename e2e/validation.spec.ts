import { test, expect, type Page } from '@playwright/test';
import {
  PARTICIPANT_MESSAGE_FIXTURE,
  chatLength,
  importCoverage,
  openApp,
  send,
  submit,
  waitAssistant,
} from './helpers';
import { storedEval } from './storage';

test('warns when a group reference has no matching frame', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  await submit(page, 'Put the manual check in a frame without a frame.');
  await expect(page.getByText(/"[^"]+" refers to a group frame that does not exist/)).toBeVisible();
  await expect(page.locator('.bg-red-50')).toHaveCount(0);

  const graph = await storedEval(page, (store) =>
    JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph,
  );
  expect(graph.elements.find((element: { type: string }) => element.type.endsWith('Task'))?.group).toBe(
    'Manual Step',
  );
});

test('blocks three link events sharing one link name', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  await send(page, 'Add three links named DUP.');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Apply structural change?');
  await dialog.getByRole('button', { name: 'Apply change' }).click();
  await expect(page.getByText(/Off-page link "DUP" needs exactly one throw and one catch event/).first()).toBeVisible();

  const graph = await storedEval(page, (store) =>
    JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph,
  );
  expect(graph.elements.some((element: { id: string }) => element.id.startsWith('link_dup_'))).toBe(false);
});

test('warns when a link pair crosses pools', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', PARTICIPANT_MESSAGE_FIXTURE);
  await expect
    .poll(async () => storedEval(page, (store) => !!store['bpmn-studio.richGraph.v2']))
    .toBe(true);

  const before = await chatLength(page);
  await send(page, 'Pair a cross-pool link.');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Apply structural change?');
  await dialog.getByRole('button', { name: 'Apply change' }).click();
  await waitAssistant(page, before);
  await expect(page.getByText(/link CROSS pairs events in different pools/)).toBeVisible();
  await expect(page.locator('.bg-red-50')).toHaveCount(0);
});

test('repairs a semantically invalid edit once', async ({ page }) => {
  await openApp(page);
  await importCoverage(page);

  await submit(page, "Rename 'Manual check' to 'Manual review' and break semantic.");
  const start = await storedEval(page, (store) => {
    const graph = JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null').graph;
    return graph.elements.find((element: { id: string }) => element.id === 'start');
  });
  expect(start.eventDefinition).toBeUndefined();
  await expect(page.locator('.bg-red-50')).toHaveCount(0);
  await expect(page.locator('.djs-element').first()).toBeVisible();
});

const processXml = (body: string) => `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Defs">
  <bpmn:process id="P" isExecutable="false">${body}</bpmn:process>
</bpmn:definitions>`;

async function importXml(page: Page, xml: string) {
  await page.setInputFiles('input[type=file]', {
    name: 'gateways.bpmn',
    mimeType: 'text/xml',
    buffer: Buffer.from(xml),
  });
  await expect(page.locator('.djs-element').first()).toBeVisible();
  await expect
    .poll(async () => storedEval(page, (store) => !!store['bpmn-studio.richGraph.v2']))
    .toBe(true);
}

test('a merge gateway with several incoming flows gets no one-outgoing-flow warning', async ({ page }) => {
  await openApp(page);
  await importXml(
    page,
    processXml(`
    <bpmn:startEvent id="s" name="Start" />
    <bpmn:task id="a" name="Check request" />
    <bpmn:exclusiveGateway id="split_gw" name="Valid?" />
    <bpmn:task id="fix" name="Fix request" />
    <bpmn:task id="ship" name="Ship order" />
    <bpmn:exclusiveGateway id="merge_gw" />
    <bpmn:endEvent id="e" name="Done" />
    <bpmn:sequenceFlow id="f1" sourceRef="s" targetRef="a" />
    <bpmn:sequenceFlow id="f2" sourceRef="a" targetRef="split_gw" />
    <bpmn:sequenceFlow id="f3" sourceRef="split_gw" targetRef="fix" />
    <bpmn:sequenceFlow id="f4" sourceRef="split_gw" targetRef="ship" />
    <bpmn:sequenceFlow id="f5" sourceRef="fix" targetRef="merge_gw" />
    <bpmn:sequenceFlow id="f6" sourceRef="ship" targetRef="merge_gw" />
    <bpmn:sequenceFlow id="f7" sourceRef="merge_gw" targetRef="e" />`),
  );
  await page.waitForTimeout(500);
  await expect(page.getByText(/gateway has one outgoing flow/)).toHaveCount(0);
  await expect(page.getByText('merge_gw')).toHaveCount(0);
  await expect(page.locator('.bg-amber-50')).toHaveCount(0);
});

test('a real split that lost a branch still warns, naming the gateway and never its id', async ({ page }) => {
  await openApp(page);
  await importXml(
    page,
    processXml(`
    <bpmn:startEvent id="s" name="Start" />
    <bpmn:exclusiveGateway id="named_gw" name="Approved?" />
    <bpmn:exclusiveGateway id="blank_gw" />
    <bpmn:endEvent id="e" name="Done" />
    <bpmn:sequenceFlow id="f1" sourceRef="s" targetRef="named_gw" />
    <bpmn:sequenceFlow id="f2" sourceRef="named_gw" targetRef="blank_gw" />
    <bpmn:sequenceFlow id="f3" sourceRef="blank_gw" targetRef="e" />`),
  );
  await expect(page.getByText('"Approved?" gateway has one outgoing flow')).toBeVisible();
  await expect(page.getByText('An unnamed gateway has one outgoing flow')).toBeVisible();
  await expect(page.getByText('blank_gw')).toHaveCount(0);
});
