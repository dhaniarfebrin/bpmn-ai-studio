import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { MOCK_BASE_URL, exportAs } from './helpers';
import { storedEval } from './storage';

// What a v0.4.0 browser holds for a Camunda 7 diagram with a message start event: the Message root in
// `definitions.roots` and the reference in `ext`, a graph v0.4.0's own importer made of
// src/lib/fixtures/camunda/c7/message-start-process.bpmn. It is migrated at load: one root in the
// exported file, the reference intact.
const graph: unknown = JSON.parse(readFileSync('src/lib/fixtures/storage/v0.4.0-graphs.json', 'utf8'))['c7/message-start-process.bpmn'];
const SAVED_AT = '2026-02-03T04:05:06.000Z';

type Stored = {
  messages?: { id: string; name: string }[];
  definitions?: unknown;
  elements: { id: string; ref?: string; ext?: unknown }[];
};
const storedRecord = (page: Page): Promise<{ savedAt: string; graph: Stored }> =>
  storedEval(page, (store) => JSON.parse(store['bpmn-studio.richGraph.v2'] || 'null'));

async function exportXml(page: Page): Promise<string> {
  const download = page.waitForEvent('download');
  await exportAs(page, 'BPMN');
  return readFile((await (await download).path()) as string, 'utf8');
}

test('a v0.4.0 graph with a message root exports one root and the right reference', async ({ page }) => {
  // Seed once: the reload below must see what the app saved, not the v0.4.0 record again.
  await page.addInitScript(
    ({ baseUrl, seed, savedAt }) => {
      localStorage.setItem(
        'bpmn-ai-storage',
        JSON.stringify({
          state: {
            provider: 'router',
            apiKey: 'test-key',
            isConfigured: true,
            hasAcknowledgedPrivacy: true,
            propertiesPanelCollapsed: true,
            availableModels: [],
            routerBaseUrl: baseUrl,
            routerModels: [{ id: 'mock', label: 'Mock' }],
          },
          version: 0,
        }),
      );
      if (sessionStorage.getItem('v040-seeded')) return;
      sessionStorage.setItem('v040-seeded', '1');
      localStorage.setItem('bpmn-studio.richGraph.v2', JSON.stringify({ version: 2, savedAt, graph: seed }));
    },
    { baseUrl: MOCK_BASE_URL, seed: graph, savedAt: SAVED_AT },
  );

  await page.goto('/');
  await expect(page.locator('.djs-element[data-element-id="StartEvent_1"]').first()).toBeVisible();

  const check = async () => {
    const xml = await exportXml(page);
    expect(xml.match(/<bpmn:message\b/g)).toHaveLength(1);
    expect(xml).toMatch(/<bpmn:message\b[^>]*\bid="Message_1"[^>]*\bname="instantiationMessage"/);
    expect(xml.match(/<bpmn:messageEventDefinition\b[^>]*\bmessageRef="Message_1"/g)).toHaveLength(1);
    expect(xml.match(/\bmessageRef=/g)).toHaveLength(1);
  };
  await check();

  // The stored record is in the new shape, under the savedAt it had.
  const record = await storedRecord(page);
  expect(record.savedAt).toBe(SAVED_AT);
  expect(record.graph.messages).toEqual([{ id: 'Message_1', name: 'instantiationMessage' }]);
  expect(record.graph.definitions).toBeUndefined();
  expect(record.graph.elements.find((element) => element.id === 'StartEvent_1')).toMatchObject({ ref: 'Message_1' });
  expect(record.graph.elements.find((element) => element.id === 'StartEvent_1')?.ext).toBeUndefined();

  await page.reload();
  await expect(page.locator('.djs-element[data-element-id="StartEvent_1"]').first()).toBeVisible();
  await check();
  expect((await storedRecord(page)).graph.messages).toHaveLength(1);
});
