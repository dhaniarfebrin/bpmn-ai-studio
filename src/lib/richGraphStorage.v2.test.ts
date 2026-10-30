import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RichGraph } from './richGraphSchema';
import { clearRichGraph, isRichGraphWriteBlocked, loadRichGraph, saveRichGraph } from './richGraphStorage';
import { clearGraphSnapshots, countGraphSnapshots, pushGraphSnapshot } from './graphSnapshotStorage';
import { storageMigrationFailures } from './storageMigrate';
import { blackBoxGraph } from './testing/blackBoxGraph';
import { createDiagram, resetPageState, setActiveDiagramId } from './workspace';
import { en } from '../i18n/en';

const V1 = 'bpmn-studio.richGraph.v1';
const V2 = 'bpmn-studio.richGraph.v2';
const plain = () => blackBoxGraph();
const withSlot = (): RichGraph => ({ ...plain(), target: 'c7' });
const put = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));
const read = (key: string) => JSON.parse(localStorage.getItem(key)!);
const quota = () => new DOMException('Quota exceeded', 'QuotaExceededError');

beforeEach(() => {
  localStorage.clear();
  resetPageState();
});
afterEach(() => vi.restoreAllMocks());

describe('loadRichGraph', () => {
  it('moves a v1 graph to v2 at load, with its savedAt, and removes v1', () => {
    put(V1, { version: 1, savedAt: '2026-01-01T00:00:00.000Z', graph: plain() });
    expect(loadRichGraph()).toEqual(plain());
    expect(read(V2)).toEqual({ version: 2, savedAt: '2026-01-01T00:00:00.000Z', graph: plain() });
    expect(localStorage.getItem(V1)).toBeNull();
    expect(storageMigrationFailures()).toBe(0);
  });

  it('lets an existing v2 win over v1 and removes v1', () => {
    put(V2, { version: 2, savedAt: '2026-01-01T00:00:00.000Z', graph: { ...plain(), description: 'v2' } });
    put(V1, { version: 1, savedAt: '2026-09-01T00:00:00.000Z', graph: { ...plain(), description: 'v1' } });
    expect(loadRichGraph()?.description).toBe('v2');
    expect(localStorage.getItem(V1)).toBeNull();
  });

  it('migrates every diagram of the workspace, not only the open one', () => {
    const { id } = createDiagram('Two');
    put(`${V1}@${id}`, { version: 1, savedAt: 'a', graph: { ...plain(), description: 'second' } });
    loadRichGraph();
    expect(read(`${V2}@${id}`).graph.description).toBe('second');
    expect(localStorage.getItem(`${V1}@${id}`)).toBeNull();
  });

  it('loads v2 with slots', () => {
    put(V2, { version: 2, savedAt: '2026-01-01T00:00:00.000Z', graph: withSlot() });
    expect(loadRichGraph()?.target).toBe('c7');
  });

  it('still shows a v1 diagram, and keeps v1, when the v2 write is refused', () => {
    const v1 = JSON.stringify({ version: 1, savedAt: 'a', graph: plain() });
    localStorage.setItem(V1, v1);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw quota();
    });
    expect(loadRichGraph()).toEqual(plain());
    expect(localStorage.getItem(V1)).toBe(v1);
    expect(localStorage.getItem(V2)).toBeNull();
    expect(storageMigrationFailures()).toBe(1);
  });

  it('leaves unparseable v1 data in place and says so in diagnostics', () => {
    localStorage.setItem(V1, '{broken');
    expect(loadRichGraph()).toBeNull();
    expect(localStorage.getItem(V1)).toBe('{broken');
    expect(localStorage.getItem('bpmn-studio.diagnostics.v1')).toContain('cannot be read');
    expect(storageMigrationFailures()).toBe(0);
  });

  it('returns null for corrupt v2 without locking the diagram', () => {
    localStorage.setItem(V2, '{broken');
    expect(loadRichGraph()).toBeNull();
    expect(isRichGraphWriteBlocked()).toBe(false);
    expect(saveRichGraph(plain())).toBe(true);
  });
});

describe('saveRichGraph', () => {
  it('writes v2 and nothing else, with or without slots', () => {
    expect(saveRichGraph(plain())).toBe(true);
    expect(saveRichGraph(withSlot())).toBe(true);
    expect(read(V2)).toMatchObject({ version: 2 });
    expect(localStorage.getItem(V1)).toBeNull();
    expect(loadRichGraph()).toEqual(withSlot());
  });

  it('does not touch any key when the v2 write hits the quota', () => {
    saveRichGraph(plain());
    const before = localStorage.getItem(V2);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw quota();
    });
    expect(saveRichGraph({ ...plain(), description: 'changed' })).toBe(false);
    expect(localStorage.getItem(V2)).toBe(before);
  });

  it('scopes the v2 key to the active diagram', () => {
    const { id } = createDiagram('Two');
    setActiveDiagramId(id);
    resetPageState();
    expect(saveRichGraph(plain())).toBe(true);
    expect(localStorage.getItem(`${V2}@${id}`)).not.toBeNull();
    expect(localStorage.getItem(V2)).toBeNull();
  });
});

describe('a diagram from a newer build', () => {
  const rawNewer = JSON.stringify({ version: 3, savedAt: '2026-03-01T00:00:00.000Z', graph: { future: true } });

  it.each([
    ['a v2 key with a higher record version', () => localStorage.setItem(V2, rawNewer)],
    ['a v3 key', () => localStorage.setItem('bpmn-studio.richGraph.v3', rawNewer)],
  ])('is not shown, migrated, saved over or cleared (%s)', (_name, arrange) => {
    localStorage.setItem(V1, JSON.stringify({ version: 1, savedAt: 'a', graph: plain() }));
    arrange();
    const snapshot = Object.fromEntries(Object.entries(localStorage));

    expect(loadRichGraph()).toBeNull();
    expect(isRichGraphWriteBlocked()).toBe(true);
    expect(saveRichGraph(plain())).toBe(false);
    clearRichGraph();

    const after = Object.fromEntries(Object.entries(localStorage));
    // Only the diagnostics log may have grown; every storage key is as it was.
    delete after['bpmn-studio.diagnostics.v1'];
    expect(after).toEqual(snapshot);
  });

  it('unlocks once the data is gone', () => {
    localStorage.setItem(V2, rawNewer);
    loadRichGraph();
    localStorage.removeItem(V2);
    expect(loadRichGraph()).toBeNull();
    expect(isRichGraphWriteBlocked()).toBe(false);
  });

  it('keeps snapshots of a newer build untouched', () => {
    const raw = JSON.stringify({ version: 3, snapshots: [{ future: true }] });
    localStorage.setItem('bpmn-studio.graphSnapshots.v2', raw);
    expect(countGraphSnapshots()).toBe(0);
    pushGraphSnapshot({ graph: plain(), xml: '<xml/>' });
    clearGraphSnapshots();
    expect(localStorage.getItem('bpmn-studio.graphSnapshots.v2')).toBe(raw);
    expect(localStorage.getItem('bpmn-studio.graphSnapshots.v1')).toBeNull();
  });

  it('tells the user in the store and keeps the data', async () => {
    localStorage.setItem(V2, rawNewer);
    vi.resetModules();
    const { useAppStore } = await import('../store/useAppStore');
    expect(useAppStore.getState().richGraph).toBeNull();
    expect(useAppStore.getState().bpmnImportWarnings).toEqual([en['storage.newerVersion']]);

    useAppStore.getState().setRichGraph(plain());
    expect(useAppStore.getState().bpmnImportWarnings.at(-1)).toBe(en['storage.newerVersion']);
    expect(localStorage.getItem(V2)).toBe(rawNewer);
    expect(localStorage.getItem(V1)).toBeNull();
  });

  it('shows the existing storage-full message in the store when a v1 diagram could not be moved', async () => {
    localStorage.setItem(V1, JSON.stringify({ version: 1, savedAt: 'a', graph: plain() }));
    const set = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === V2) throw quota();
      set.call(this, key, value);
    });
    vi.resetModules();
    const { useAppStore } = await import('../store/useAppStore');
    expect(useAppStore.getState().richGraph).toEqual(plain());
    expect(useAppStore.getState().bpmnImportWarnings).toEqual([en['errors.storageFull']]);
    expect(localStorage.getItem(V1)).not.toBeNull();
  });
});

describe('clearRichGraph', () => {
  it('removes v2 and a leftover v1, so the old diagram does not come back', () => {
    saveRichGraph(plain());
    localStorage.setItem(V1, JSON.stringify({ version: 1, savedAt: 'a', graph: plain() }));
    clearRichGraph();
    expect(localStorage.getItem(V2)).toBeNull();
    expect(localStorage.getItem(V1)).toBeNull();
    expect(loadRichGraph()).toBeNull();
  });
});
