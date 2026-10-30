import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { MOCK_BASE_URL } from './helpers';

// The localStorage a v0.3.1 browser holds (two diagrams, chat, one snapshot). The manual canvas draft
// and the arranged flag are left out so the canvas is drawn from the saved graph.
const stored: Record<string, unknown> = JSON.parse(readFileSync('src/lib/fixtures/storage/v0.3.1.json', 'utf8'));
delete stored['bpmn-studio.canvasDraft.v1'];
delete stored['bpmn-studio.arranged.v1'];

const V1_KEYS = [
  'bpmn-studio.richGraph.v1',
  'bpmn-studio.richGraph.v1@d9k2x1ab',
  'bpmn-studio.graphSnapshots.v1',
];
const V2_KEYS = [
  'bpmn-studio.richGraph.v2',
  'bpmn-studio.richGraph.v2@d9k2x1ab',
  'bpmn-studio.graphSnapshots.v2',
];

test('v1 storage is shown on load and moved to v2, the v1 keys are gone', async ({ page }) => {
  // Seed once: the reload below must see what the app saved, not the v0.3.1 keys again.
  await page.addInitScript(
    ({ baseUrl, seed }) => {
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
      if (sessionStorage.getItem('v1-seeded')) return;
      sessionStorage.setItem('v1-seeded', '1');
      for (const [key, value] of Object.entries(seed)) {
        localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
      }
    },
    { baseUrl: MOCK_BASE_URL, seed: stored },
  );

  const keys = () =>
    page.evaluate(
      ([v1, v2]) => ({
        v1: v1.filter((key) => localStorage.getItem(key) !== null),
        v2: v2.filter((key) => localStorage.getItem(key) !== null),
        chat: localStorage.getItem('bpmn-studio.chat.v1'),
      }),
      [V1_KEYS, V2_KEYS] as const,
    );

  await page.goto('/');
  const start = page.locator('.djs-element[data-element-id="Start_Order"]');
  await expect(start).toHaveCount(1);
  await expect(page.locator('.djs-element[data-element-id="Task_Check"]')).toHaveCount(1);

  let state = await keys();
  expect(state.v1).toEqual([]);
  expect(state.v2).toEqual(V2_KEYS);
  expect(JSON.parse(state.chat!)).toHaveLength(4);

  await page.reload();
  await expect(start).toHaveCount(1);
  state = await keys();
  expect(state.v1).toEqual([]);
  expect(state.v2).toEqual(V2_KEYS);
});
