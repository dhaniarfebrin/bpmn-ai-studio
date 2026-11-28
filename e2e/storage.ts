import type { Page } from '@playwright/test';
import { readStored, writeStored } from './idb/idbHelpers';

// Adapter-neutral reads and writes of the app's stored keys. With E2E_STORAGE_IDB=1 the content keys (the
// MOVE_FAMILIES of src/lib/storage/migrate.ts) live in IndexedDB; the settings key and the diagnostics log stay in
// localStorage in both modes. IndexedDB writes are flushed with a short delay: poll every read you assert on.
export const STORAGE_IDB = process.env.E2E_STORAGE_IDB === '1';

// The keys that move to IndexedDB (src/lib/storage/migrate.ts:21). Literal on purpose: that module pulls the app's stores.
const MOVE_FAMILIES = [
  'richGraph',
  'chat',
  'graphSnapshots',
  'canvasDraft',
  'arranged',
  'forms',
  'formSnapshots',
  'dmn',
  'dmnSnapshots',
  'reqdoc',
  'sync',
  'workspace',
  'sync.meta',
  'sync.deletes',
].map((name) => `bpmn-studio.${name}`);

function isMoveKey(key: string): boolean {
  const match = /^(.*)\.v(\d+)(@.*)?$/.exec(key);
  return match !== null && MOVE_FAMILIES.includes(match[1] ?? '');
}

/** Every stored entry, as the app sees it: localStorage, plus the IndexedDB `kv` store with the flag on. */
export async function snapshotStore(page: Page): Promise<Record<string, string>> {
  const local = await page.evaluate(() => {
    const all: Record<string, string> = {};
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      const value = key === null ? null : localStorage.getItem(key);
      if (key !== null && value !== null) all[key] = value;
    }
    return all;
  });
  if (!STORAGE_IDB) return local;
  return { ...local, ...(await snapshotIdb(page)) };
}

/** The IndexedDB `kv` store alone (nothing in localStorage). */
export async function snapshotIdb(page: Page): Promise<Record<string, string>> {
  return page.evaluate(
    () =>
      new Promise<Record<string, string>>((resolve, reject) => {
        const open = indexedDB.open('bpmn-studio');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains('kv')) {
            db.close();
            resolve({});
            return;
          }
          const store = db.transaction('kv', 'readonly').objectStore('kv');
          const keys = store.getAllKeys();
          const values = store.getAll();
          values.onsuccess = () => {
            db.close();
            const all: Record<string, string> = {};
            (keys.result as string[]).forEach((key, i) => {
              all[key] = values.result[i] as string;
            });
            resolve(all);
          };
          values.onerror = () => {
            db.close();
            reject(values.error);
          };
        };
      }),
  );
}

/**
 * `page.evaluate(fn)` where `fn` reads the stored entries from its `store` argument (key -> value) instead of
 * localStorage. Call it inside `expect.poll` when the value is written after an action.
 */
export async function storedEval<R>(page: Page, fn: (store: Record<string, string>) => R): Promise<R> {
  return page.evaluate(fn, await snapshotStore(page));
}

/**
 * The id of the diagram with this name, or undefined. The diagram list is one `workspace.v1` key, or with IndexedDB
 * one `workspaceEntry.v1@<id>` key per diagram. Poll it: a new diagram is stored with a short delay.
 */
export async function diagramIdByName(page: Page, name: string): Promise<string | undefined> {
  const store = await snapshotStore(page);
  const listed = (JSON.parse(store['bpmn-studio.workspace.v1'] || '{}').diagrams ?? []) as { id: string; name: string }[];
  const entries = Object.entries(store)
    .filter(([key]) => key.startsWith('bpmn-studio.workspaceEntry.v1@'))
    .map(([, value]) => JSON.parse(value) as { id: string; name: string });
  return [...listed, ...entries].find((entry) => entry.name === name)?.id;
}

export async function readKey(page: Page, key: string): Promise<string | null> {
  if (STORAGE_IDB && isMoveKey(key)) return readStored(page, key);
  return page.evaluate((k) => localStorage.getItem(k), key);
}

export async function readKeysByPrefix(page: Page, prefix: string): Promise<string[]> {
  return Object.keys(await snapshotStore(page)).filter((key) => key.startsWith(prefix));
}

export async function writeKey(page: Page, key: string, value: string): Promise<void> {
  if (STORAGE_IDB && isMoveKey(key)) return writeStored(page, key, value);
  await page.evaluate(([k, v]) => localStorage.setItem(k as string, v as string), [key, value]);
}

export async function removeKey(page: Page, key: string): Promise<void> {
  if (STORAGE_IDB && isMoveKey(key)) {
    await page.evaluate(
      (k) =>
        new Promise<void>((resolve, reject) => {
          const open = indexedDB.open('bpmn-studio');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction('kv', 'readwrite');
            tx.objectStore('kv').delete(k);
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          };
        }),
      key,
    );
    return;
  }
  await page.evaluate((k) => localStorage.removeItem(k), key);
}
