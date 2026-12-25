import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { MOCK_BASE_URL } from './helpers';
import { STORAGE_IDB, snapshotIdb, snapshotStore } from './storage';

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

  const keys = async () => {
    // The migration never writes localStorage, so with IndexedDB the old v1 entries stay there (for a downgrade):
    // what must hold is that the store the app now uses has the v2 layout only.
    const all = STORAGE_IDB ? await snapshotIdb(page) : await snapshotStore(page);
    return {
      v1: V1_KEYS.filter((key) => key in all),
      v2: V2_KEYS.filter((key) => key in all),
      chat: all['bpmn-studio.chat.v1'] ?? null,
    };
  };

  await page.goto('/');
  const start = page.locator('.djs-element[data-element-id="Start_Order"]');
  await expect(start).toHaveCount(1);
  await expect(page.locator('.djs-element[data-element-id="Task_Check"]')).toHaveCount(1);

  // With IndexedDB the moved keys are written with a short delay: wait for the v2 layout before asserting.
  await expect.poll(async () => (await keys()).v2).toEqual(V2_KEYS);
  let state = await keys();
  expect(state.v1).toEqual([]);
  expect(state.v2).toEqual(V2_KEYS);
  expect(JSON.parse(state.chat!)).toHaveLength(4);

  await page.reload();
  await expect(start).toHaveCount(1);
  await expect.poll(async () => (await keys()).v2).toEqual(V2_KEYS);
  state = await keys();
  expect(state.v1).toEqual([]);
  expect(state.v2).toEqual(V2_KEYS);
});
