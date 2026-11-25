import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';

export const WORKSPACE_KEY = 'bpmn-studio.workspace.v1';
export const CHAT_KEY = 'bpmn-studio.chat.v1';
export const GRAPH_KEY = 'bpmn-studio.richGraph.v2';
export const MARKER_KEY = 'bpmn-studio.idbMigration.v1';

// A v0.3.1 profile (two diagrams: "Order process" and "Refund", chat, a graph each) in the v2 key layout,
// so the app does not rewrite the graph keys on load and the stored values stay comparable byte for byte.
const fixture: Record<string, { savedAt?: string; graph?: unknown } | unknown> = JSON.parse(
  readFileSync('src/lib/fixtures/storage/v0.3.1.json', 'utf8'),
);

export function seedEntries(): Record<string, string> {
  const entries: Record<string, string> = {};
  for (const scope of ['', '@d9k2x1ab']) {
    const v1 = fixture[`bpmn-studio.richGraph.v1${scope}`] as { savedAt: string; graph: unknown } | undefined;
    if (v1) entries[`${GRAPH_KEY}${scope}`] = JSON.stringify({ version: 2, savedAt: v1.savedAt, graph: v1.graph });
  }
  entries[WORKSPACE_KEY] = JSON.stringify(fixture[WORKSPACE_KEY]);
  entries[CHAT_KEY] = JSON.stringify(fixture[CHAT_KEY]);
  return entries;
}

/** Settings the app needs to open straight on the canvas; written on every load (the settings key never moves to IndexedDB). */
export async function seedSettings(page: Page) {
  await page.addInitScript(() => {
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
          routerBaseUrl: 'http://127.0.0.1:1/v1',
          routerModels: [{ id: 'mock', label: 'Mock' }],
        },
        version: 0,
      }),
    );
    localStorage.setItem('bpmn-studio.debug.motion', 'off');
  });
}

/**
 * Seeds localStorage on the first load only (a sessionStorage flag): the reloads in a spec must see
 * what the app stored, not the seed again. `openApp` from e2e/helpers.ts is not used for the same reason.
 */
export async function seedLocalStorageOnce(page: Page, entries: Record<string, string>) {
  await seedSettings(page);
  await page.addInitScript((seed) => {
    if (sessionStorage.getItem('idb-seeded')) return;
    sessionStorage.setItem('idb-seeded', '1');
    for (const [key, value] of Object.entries(seed)) localStorage.setItem(key, value);
  }, entries);
}

/** One value of the app's IndexedDB (`bpmn-studio` / `kv`), or null. Poll it: writes are flushed with a short delay. */
export async function readStored(page: Page, key: string): Promise<string | null> {
  return page.evaluate(
    (k) =>
      new Promise<string | null>((resolve, reject) => {
        const open = indexedDB.open('bpmn-studio');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const req = db.transaction('kv', 'readonly').objectStore('kv').get(k);
          req.onsuccess = () => {
            db.close();
            resolve((req.result as string | undefined) ?? null);
          };
          req.onerror = () => {
            db.close();
            reject(req.error);
          };
        };
      }),
    key,
  );
}

/** Writes one value straight into the app's IndexedDB (what another build or tab would have stored). */
export async function writeStored(page: Page, key: string, value: string): Promise<void> {
  await page.evaluate(
    ([k, v]) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('bpmn-studio');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('kv', 'readwrite');
          tx.objectStore('kv').put(v, k);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    [key, value] as const,
  );
}
