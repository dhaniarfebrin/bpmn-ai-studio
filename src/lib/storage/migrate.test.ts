import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DELETES_KEY, META_KEY } from '../cloud/syncState';
import { clearDiagnostics, getDiagnostics } from '../diagnostics';
import { fakeTabHub } from '../testing/fakeTabs';
import { memoryKvStore } from '../testing/memoryKvStore';
import { setCurrentLocale } from '../../i18n';
import { setStoragePort } from '../storagePort';
import { SCOPED_BASE_KEYS, WORKSPACE_STORAGE_KEY, getActiveDiagramId, listDiagrams, workspaceEntryKey } from '../workspace';
import { startTab, type TabRuntime } from './boot';
import { MIGRATED_HINT_KEY, readMigratedHint, writeMigratedHint } from './journal';
import {
  MIGRATION_MARKER_KEY,
  fingerprint,
  getMigrationReport,
  isMoveKey,
  migrateFromLocalStorage,
  readLocalMoveKeys,
  reconcileAfterDowngrade,
  resetMigrationReport,
  type MigrationMarker,
} from './migrate';

const STAY = [
  'bpmn-studio.journal.v1',
  'bpmn-studio.journal.v1.tab1',
  'bpmn-studio.diagnostics.v1',
  'bpmn-studio.backupReminder.v1',
  'bpmn-studio.debug.x',
  'bpmn-studio.jsonModeRejected.v1',
  'bpmn-ai-studio:video-options:v1',
  'bpmn-ai-storage',
  MIGRATED_HINT_KEY,
  MIGRATION_MARKER_KEY,
  'bpmn-studio.workspaceEntry.v1@d1',
  'bpmn-studio.workspaceActive.v1',
];
const diagnostics = (level: string) => getDiagnostics().filter((entry) => entry.level === level);
const marker = (store: ReturnType<typeof memoryKvStore>) => JSON.parse(store.data.get(MIGRATION_MARKER_KEY)!) as MigrationMarker;

beforeEach(() => {
  setCurrentLocale('en');
  localStorage.clear();
  clearDiagnostics();
  resetMigrationReport();
});

function seedProfile() {
  localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify({ version: 1, activeId: 'd2', diagrams: [] }));
  localStorage.setItem('bpmn-studio.richGraph.v2', '{"a":1}');
  localStorage.setItem('bpmn-studio.richGraph.v2@d2', '{"b":"é😀"}');
  localStorage.setItem('bpmn-studio.chat.v1@d2', '[]');
  localStorage.setItem(META_KEY, '{"m":1}');
  localStorage.setItem(DELETES_KEY, '["x"]');
  for (const key of STAY) if (key !== MIGRATED_HINT_KEY && key !== MIGRATION_MARKER_KEY) localStorage.setItem(key, 'stay');
}

describe('K1 key table', () => {
  it('every MOVE key is moved, every STAY key is not', () => {
    for (const base of [...SCOPED_BASE_KEYS, WORKSPACE_STORAGE_KEY, META_KEY, DELETES_KEY]) {
      expect(isMoveKey(base), base).toBe(true);
      expect(isMoveKey(`${base}@d1`), `${base}@d1`).toBe(true);
      expect(isMoveKey(base.replace(/\.v\d+$/, '.v3')), `${base} v3`).toBe(true);
    }
    for (const key of STAY) expect(isMoveKey(key), key).toBe(false);
  });
});

describe('migrateFromLocalStorage', () => {
  it('M1 empty localStorage writes a marker with count 0', async () => {
    const store = memoryKvStore();
    expect(await migrateFromLocalStorage(store, { locks: null })).toEqual({ kind: 'copied', count: 0, chars: 0 });
    expect(marker(store)).toMatchObject({ version: 1, from: 'localStorage', count: 0, manifest: {} });
    expect(readMigratedHint()).toBe(true);
  });

  it('M2 typical profile: MOVE keys copied byte for byte, STAY keys absent, localStorage untouched', async () => {
    seedProfile();
    const before = Object.fromEntries(Object.entries(localStorage));
    const store = memoryKvStore();
    const result = await migrateFromLocalStorage(store, { locks: null });
    expect(result).toMatchObject({ kind: 'copied', count: 6 });
    const moved = [...store.data.keys()].filter((key) => key !== MIGRATION_MARKER_KEY).sort();
    expect(moved).toEqual([WORKSPACE_STORAGE_KEY, 'bpmn-studio.richGraph.v2', 'bpmn-studio.richGraph.v2@d2', 'bpmn-studio.chat.v1@d2', META_KEY, DELETES_KEY].sort());
    for (const key of moved) expect(store.data.get(key)).toBe(localStorage.getItem(key));
    expect(marker(store).lsActiveId).toBe('d2');
    expect(marker(store).manifest['bpmn-studio.richGraph.v2']).toBe(fingerprint('{"a":1}'));
    const moveKeys = (all: Record<string, string>) => Object.fromEntries(Object.entries(all).filter(([key]) => isMoveKey(key)));
    expect(moveKeys(Object.fromEntries(Object.entries(localStorage)))).toEqual(moveKeys(before));
    expect(localStorage.getItem('bpmn-studio.journal.v1')).toBe('stay');
    expect(readMigratedHint()).toBe(true);
    expect(getMigrationReport()?.copied).toBe(6);
  });

  it('M3 a corrupted JSON value is copied verbatim', async () => {
    localStorage.setItem('bpmn-studio.richGraph.v2', '{not json');
    const store = memoryKvStore();
    await migrateFromLocalStorage(store, { locks: null });
    expect(store.data.get('bpmn-studio.richGraph.v2')).toBe('{not json');
  });

  it('M4 v3 and v1 leftovers are copied', async () => {
    localStorage.setItem('bpmn-studio.richGraph.v1', 'old');
    localStorage.setItem('bpmn-studio.richGraph.v3', 'new');
    const store = memoryKvStore();
    await migrateFromLocalStorage(store, { locks: null });
    expect(store.data.get('bpmn-studio.richGraph.v1')).toBe('old');
    expect(store.data.get('bpmn-studio.richGraph.v3')).toBe('new');
  });

  it('M5 about 4 Mi chars go in one batch', async () => {
    const big = 'x'.repeat(4 * 1024 * 1024);
    const ls = { length: 1, key: (i: number) => (i === 0 ? 'bpmn-studio.richGraph.v2' : null), getItem: () => big };
    const store = memoryKvStore();
    const result = await migrateFromLocalStorage(store, { locks: null, ls });
    expect(result.kind).toBe('copied');
    expect(store.batches).toHaveLength(1);
    expect(store.data.get('bpmn-studio.richGraph.v2')).toBe(big);
  });

  it('M6 a quota error leaves no marker and no hint, reason quota', async () => {
    localStorage.setItem('bpmn-studio.richGraph.v2', '1');
    const store = memoryKvStore();
    store.failNext(new DOMException('full', 'QuotaExceededError'));
    expect(await migrateFromLocalStorage(store, { locks: null })).toEqual({ kind: 'fallback', reason: 'quota' });
    expect(store.data.size).toBe(0);
    expect(readMigratedHint()).toBe(false);
    expect(diagnostics('error')).toHaveLength(1);
  });

  it('M7 an abort stores nothing and the next call copies', async () => {
    localStorage.setItem('bpmn-studio.richGraph.v2', '1');
    const store = memoryKvStore();
    store.failNext(new Error('aborted'));
    expect(await migrateFromLocalStorage(store, { locks: null })).toEqual({ kind: 'fallback', reason: 'write-failed' });
    expect(store.data.size).toBe(0);
    expect((await migrateFromLocalStorage(store, { locks: null })).kind).toBe('copied');
  });

  it('M8 a read-back mismatch deletes marker and puts', async () => {
    localStorage.setItem('bpmn-studio.richGraph.v2', '1');
    const store = memoryKvStore();
    const getMany = store.getMany;
    let reads = 0;
    store.getMany = async (keys) => {
      const found = await getMany(keys);
      reads += 1;
      if (reads === 2) found.set('bpmn-studio.richGraph.v2', 'other');
      return found;
    };
    expect(await migrateFromLocalStorage(store, { locks: null })).toEqual({ kind: 'fallback', reason: 'readback' });
    expect(store.data.size).toBe(0);
    expect(readMigratedHint()).toBe(false);
  });

  it('M9 a present marker is already; nothing is written and a missing hint is rewritten', async () => {
    const store = memoryKvStore(new Map([[MIGRATION_MARKER_KEY, JSON.stringify({ version: 1, at: '2026-01-01T00:00:00.000Z' })]]));
    expect(await migrateFromLocalStorage(store, { locks: null })).toEqual({ kind: 'already' });
    expect(store.batches).toHaveLength(0);
    expect(localStorage.getItem(MIGRATED_HINT_KEY)).toBe('2026-01-01T00:00:00.000Z');
  });

  it('M10 IndexedDB MOVE keys without a marker are adopted, values untouched', async () => {
    localStorage.setItem('bpmn-studio.richGraph.v2', 'ls');
    const store = memoryKvStore(new Map([['bpmn-studio.richGraph.v2', 'idb']]));
    expect(await migrateFromLocalStorage(store, { locks: null })).toEqual({ kind: 'adopted-existing' });
    expect(store.data.get('bpmn-studio.richGraph.v2')).toBe('idb');
    expect(store.data.has(MIGRATION_MARKER_KEY)).toBe(true);
    expect(readMigratedHint()).toBe(true);
  });

  it('M11 a hint without a marker restores', async () => {
    writeMigratedHint('2026-01-01T00:00:00.000Z');
    localStorage.setItem('bpmn-studio.richGraph.v2', '1');
    const store = memoryKvStore();
    expect(await migrateFromLocalStorage(store, { locks: null })).toEqual({ kind: 'restored', count: 1 });
    expect(getMigrationReport()?.restored).toBe(true);
  });

  it('M12 two tabs with locks: one copy batch', async () => {
    localStorage.setItem('bpmn-studio.richGraph.v2', '1');
    const hub = fakeTabHub();
    const store = memoryKvStore();
    const results = await Promise.all([
      migrateFromLocalStorage(store, { locks: hub.locks }),
      migrateFromLocalStorage(store, { locks: hub.locks }),
    ]);
    expect(results.map((r) => r.kind).sort()).toEqual(['already', 'copied']);
    expect(store.batches).toHaveLength(1);
  });

  it('M13 two tabs without locks: putIfAbsent lets one win', async () => {
    localStorage.setItem('bpmn-studio.richGraph.v2', '1');
    const store = memoryKvStore();
    const results = await Promise.all([migrateFromLocalStorage(store, { locks: null }), migrateFromLocalStorage(store, { locks: null })]);
    expect(results.map((r) => r.kind).sort()).toEqual(['already', 'copied']);
    expect(store.batches).toHaveLength(1);
  });

  it('M14 an unreadable localStorage copies nothing and warns', async () => {
    const ls = {
      length: 1,
      key: () => {
        throw new Error('blocked');
      },
      getItem: () => null,
    };
    expect(readLocalMoveKeys(ls)).toBeNull();
    const store = memoryKvStore();
    expect(await migrateFromLocalStorage(store, { locks: null, ls })).toMatchObject({ kind: 'copied', count: 0 });
    expect(diagnostics('warn')).toHaveLength(1);
  });

  it('works over a real IndexedDB store', async () => {
    const { openIdbStore } = await import('./idbStore');
    localStorage.setItem('bpmn-studio.richGraph.v2', '1');
    const store = await openIdbStore({ name: 'migrate-real' });
    expect((await migrateFromLocalStorage(store, { locks: null })).kind).toBe('copied');
    expect((await migrateFromLocalStorage(store, { locks: null })).kind).toBe('already');
    store.close();
  });
});

describe('reconcileAfterDowngrade', () => {
  const T1 = '2026-01-01T00:00:00.000Z';
  const T2 = '2026-02-01T00:00:00.000Z';
  const T3 = '2026-03-01T00:00:00.000Z';
  const GRAPH = 'bpmn-studio.richGraph.v2';
  const DRAFT = 'bpmn-studio.canvasDraft.v1';
  const ARRANGED = 'bpmn-studio.arranged.v1';
  const SYNC = 'bpmn-studio.sync.v1';
  const SUFFIX = '(copy from older version)';
  const tabs: TabRuntime[] = [];

  const index = (stamp: string, ids: string[] = ['d1'], active = ids[0]) =>
    JSON.stringify({ version: 1, activeId: active, diagrams: ids.map((id) => ({ id, name: id === 'default' ? 'Main' : `Diagram ${id}`, updatedAt: stamp })) });
  const entry = (id: string, stamp: string, name = `Diagram ${id}`) => JSON.stringify({ version: 1, id, name, updatedAt: stamp, order: 5 });
  const ls = (entries: Record<string, string | null>) => {
    for (const [key, value] of Object.entries(entries)) {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    }
  };
  let copyCount = 0;
  const newId = () => `copy${(copyCount += 1)}`;

  async function boot(seed: Record<string, string>, hub = fakeTabHub(), store = memoryKvStore(), tabId?: string) {
    ls(seed);
    await migrateFromLocalStorage(store, { locks: null });
    const tab = await startTab(store, { tabId, locks: hub.locks, channel: hub.channel, estimate: () => Promise.resolve(undefined) });
    tabs.push(tab);
    setStoragePort(tab.port);
    return { store, tab, port: tab.port, hub };
  }
  const reconcile = (port: TabRuntime['port'], hub?: ReturnType<typeof fakeTabHub>) =>
    reconcileAfterDowngrade(port, { locks: hub ? hub.locks : null, newId });

  beforeEach(() => {
    copyCount = 0;
  });
  afterEach(() => {
    for (const tab of tabs.splice(0)) tab.stop();
    setStoragePort(null);
  });

  it('R1 nothing changed in localStorage: no writes', async () => {
    const { store, port } = await boot({ [WORKSPACE_STORAGE_KEY]: index(T1), [GRAPH + '@d1']: 'g' });
    const batches = store.batches.length;
    expect(await reconcile(port)).toEqual([]);
    expect(port.pendingCount()).toBe(0);
    expect(store.batches).toHaveLength(batches);
  });

  it('R2 an edit under the old build is adopted, a removed draft is removed', async () => {
    const { port } = await boot({ [WORKSPACE_STORAGE_KEY]: index(T1), [GRAPH + '@d1']: 'g1', [DRAFT + '@d1']: 'draft' });
    ls({ [GRAPH + '@d1']: 'g2', [DRAFT + '@d1']: null, [WORKSPACE_STORAGE_KEY]: index(T2) });
    expect(await reconcile(port)).toEqual(['d1']);
    expect(port.get(GRAPH + '@d1')).toBe('g2');
    expect(port.get(DRAFT + '@d1')).toBeNull();
    expect(listDiagrams().map((d) => [d.id, d.updatedAt])).toEqual([['d1', T2]]);
    expect(getMigrationReport()?.copies).toEqual([]);
  });

  it('R2b view-state written under IndexedDB does not make it changed: adopted, no copy', async () => {
    const { port } = await boot({ [WORKSPACE_STORAGE_KEY]: index(T1), [GRAPH + '@d1']: 'g1', [DRAFT + '@d1']: 'draft' });
    port.remove(DRAFT + '@d1');
    port.set(ARRANGED + '@d1', 'x');
    port.set(SYNC + '@d1', 'dirty');
    ls({ [GRAPH + '@d1']: 'g2' });
    expect(await reconcile(port)).toEqual(['d1']);
    expect(port.get(GRAPH + '@d1')).toBe('g2');
    expect(getMigrationReport()?.copies).toEqual([]);
    expect(listDiagrams()).toHaveLength(1);
  });

  it('R3 both changed, localStorage newer: it keeps the id, the copy holds the IndexedDB graph', async () => {
    const { port } = await boot({ [WORKSPACE_STORAGE_KEY]: index(T1), [GRAPH + '@d1']: 'g1' });
    port.set(GRAPH + '@d1', 'from-idb');
    port.set(SYNC + '@d1', 'sync');
    port.set(workspaceEntryKey('d1'), entry('d1', T2));
    ls({ [GRAPH + '@d1']: 'from-ls', [WORKSPACE_STORAGE_KEY]: index(T3) });
    expect(await reconcile(port)).toEqual(['d1']);
    expect(port.get(GRAPH + '@d1')).toBe('from-ls');
    expect(port.get(GRAPH + '@copy1')).toBe('from-idb');
    expect(port.get(SYNC + '@copy1')).toBeNull();
    expect(listDiagrams().find((d) => d.id === 'copy1')?.name).toBe(`Diagram d1 ${SUFFIX}`);
    expect(getMigrationReport()?.copies).toEqual([{ id: 'copy1', name: `Diagram d1 ${SUFFIX}` }]);
  });

  it('R3b the bare default diagram: copy keys are <base>@<copyId>', async () => {
    const { port } = await boot({ [WORKSPACE_STORAGE_KEY]: index(T1, ['default']), [GRAPH]: 'g1' });
    port.set(GRAPH, 'from-idb');
    port.set(workspaceEntryKey('default'), entry('default', T2, 'Main'));
    ls({ [GRAPH]: 'from-ls', [WORKSPACE_STORAGE_KEY]: index(T3, ['default']) });
    await reconcile(port);
    expect(port.get(GRAPH)).toBe('from-ls');
    expect(port.get(GRAPH + '@copy1')).toBe('from-idb');
    expect(listDiagrams().find((d) => d.id === 'copy1')?.name).toBe(`Main ${SUFFIX}`);
  });

  it.each([
    ['IndexedDB newer', T3],
    ['a tie', T2],
  ])('R4 both changed, %s: IndexedDB keeps the id, localStorage content goes to the copy', async (_label, idbStamp) => {
    const { port } = await boot({ [WORKSPACE_STORAGE_KEY]: index(T1), [GRAPH + '@d1']: 'g1' });
    port.set(GRAPH + '@d1', 'from-idb');
    port.set(workspaceEntryKey('d1'), entry('d1', idbStamp));
    ls({ [GRAPH + '@d1']: 'from-ls', [WORKSPACE_STORAGE_KEY]: index(T2) });
    await reconcile(port);
    expect(port.get(GRAPH + '@d1')).toBe('from-idb');
    expect(port.get(GRAPH + '@copy1')).toBe('from-ls');
  });

  it('R5 a diagram deleted under the old build stays in IndexedDB', async () => {
    const { port } = await boot({ [WORKSPACE_STORAGE_KEY]: index(T1, ['d1', 'd2']), [GRAPH + '@d1']: 'a', [GRAPH + '@d2']: 'b' });
    ls({ [GRAPH + '@d1']: null, [GRAPH + '@d2']: 'b2', [WORKSPACE_STORAGE_KEY]: index(T2, ['d2']) });
    expect(await reconcile(port)).toEqual(['d2']);
    expect(port.get(GRAPH + '@d1')).toBe('a');
    expect(listDiagrams().map((d) => d.id).sort()).toEqual(['d1', 'd2']);
  });

  it('R6 a diagram created under the old build is adopted with its entry', async () => {
    const { port } = await boot({ [WORKSPACE_STORAGE_KEY]: index(T1), [GRAPH + '@d1']: 'a' });
    ls({ [GRAPH + '@d9']: 'new', [WORKSPACE_STORAGE_KEY]: index(T2, ['d1', 'd9']) });
    expect(await reconcile(port)).toEqual(['d9']);
    expect(port.get(GRAPH + '@d9')).toBe('new');
    expect(listDiagrams().map((d) => [d.id, d.name])).toContainEqual(['d9', 'Diagram d9']);
  });

  it.each([
    ['localStorage', 'ls'],
    ['IndexedDB', 'idb'],
  ])('R7 a newer-version key on the %s side skips the diagram with a warning', async (_label, side) => {
    const { port } = await boot({ [WORKSPACE_STORAGE_KEY]: index(T1), [GRAPH + '@d1']: 'g1' });
    if (side === 'ls') ls({ 'bpmn-studio.richGraph.v3@d1': 'future', [GRAPH + '@d1']: 'g2' });
    else {
      port.set('bpmn-studio.richGraph.v3@d1', 'future');
      ls({ [GRAPH + '@d1']: 'g2' });
    }
    expect(await reconcile(port)).toEqual([]);
    expect(port.get(GRAPH + '@d1')).toBe('g1');
    expect(diagnostics('warn')).toHaveLength(1);
  });

  it('R8 a second boot after a conflict writes nothing', async () => {
    const { store, port } = await boot({ [WORKSPACE_STORAGE_KEY]: index(T1), [GRAPH + '@d1']: 'g1' });
    port.set(GRAPH + '@d1', 'from-idb');
    port.set(workspaceEntryKey('d1'), entry('d1', T2));
    ls({ [GRAPH + '@d1']: 'from-ls', [WORKSPACE_STORAGE_KEY]: index(T3) });
    await reconcile(port);
    const batches = store.batches.length;
    expect(await reconcile(port)).toEqual([]);
    expect(store.batches).toHaveLength(batches);
    expect(copyCount).toBe(1);
  });

  it('R9 an active id changed under the old build is adopted', async () => {
    const { port } = await boot({ [WORKSPACE_STORAGE_KEY]: index(T1, ['d1', 'd2'], 'd1'), [GRAPH + '@d1']: 'a' });
    expect(getActiveDiagramId()).toBe('d1');
    ls({ [WORKSPACE_STORAGE_KEY]: index(T1, ['d1', 'd2'], 'd2') });
    await reconcile(port);
    expect(getActiveDiagramId()).toBe('d2');
  });

  it('R10 two tabs reconciling at once make one copy', async () => {
    const hub = fakeTabHub();
    const a = await boot({ [WORKSPACE_STORAGE_KEY]: index(T1), [GRAPH + '@d1']: 'g1' }, hub, undefined, 'A');
    const b = await boot({}, hub, a.store, 'B');
    a.port.set(GRAPH + '@d1', 'from-idb');
    a.port.set(workspaceEntryKey('d1'), entry('d1', T2));
    await a.port.flush();
    ls({ [GRAPH + '@d1']: 'from-ls', [WORKSPACE_STORAGE_KEY]: index(T3) });
    await Promise.all([reconcile(a.port, hub), reconcile(b.port, hub)]);
    const copies = [...a.store.data.keys()].filter((key) => key.startsWith(GRAPH + '@copy'));
    expect(copies).toEqual([GRAPH + '@copy1']);
  });

  it('R11 the reconciled diagrams show up in listDiagrams()', async () => {
    const { port } = await boot({ [WORKSPACE_STORAGE_KEY]: index(T1, ['d1', 'd2']), [GRAPH + '@d1']: 'a', [GRAPH + '@d2']: 'b' });
    ls({ [GRAPH + '@d2']: 'b2', [GRAPH + '@d3']: 'c', [WORKSPACE_STORAGE_KEY]: index(T2, ['d1', 'd2', 'd3']) });
    const ids = await reconcile(port);
    expect(ids.sort()).toEqual(['d2', 'd3']);
    const listed = listDiagrams().map((d) => d.id);
    for (const id of ids) expect(listed).toContain(id);
    expect(listed.sort()).toEqual(['d1', 'd2', 'd3']);
  });
});
