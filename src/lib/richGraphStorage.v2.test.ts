import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RichGraph } from './richGraphSchema';
import { clearRichGraph, isRichGraphWriteBlocked, loadRichGraph, saveRichGraph } from './richGraphStorage';
import { clearGraphSnapshots, countGraphSnapshots, pushGraphSnapshot } from './graphSnapshotStorage';
import { blackBoxGraph } from './testing/blackBoxGraph';
import { createDiagram, resetPageState, setActiveDiagramId } from './workspace';
import { en } from '../i18n/en';

const V1 = 'bpmn-studio.richGraph.v1';
const V2 = 'bpmn-studio.richGraph.v2';
const plain = () => blackBoxGraph();
const withSlot = (): RichGraph => ({ ...plain(), target: 'c7' });
const put = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));
const read = (key: string) => JSON.parse(localStorage.getItem(key)!);

beforeEach(() => {
  localStorage.clear();
  resetPageState();
});
afterEach(() => vi.restoreAllMocks());

describe('loadRichGraph', () => {
  it('loads a graph that only exists under v1 and writes nothing', () => {
    put(V1, { version: 1, savedAt: '2026-01-01T00:00:00.000Z', graph: plain() });
    expect(loadRichGraph()).toEqual(plain());
    expect(localStorage.getItem(V2)).toBeNull();
  });

  it('loads v2, with slots', () => {
    put(V2, { version: 2, savedAt: '2026-01-01T00:00:00.000Z', graph: withSlot() });
    expect(loadRichGraph()?.target).toBe('c7');
  });

  it('returns null for corrupt data without locking the diagram', () => {
    localStorage.setItem(V2, '{broken');
    localStorage.setItem(V1, '[]');
    expect(loadRichGraph()).toBeNull();
    expect(isRichGraphWriteBlocked()).toBe(false);
    expect(saveRichGraph(plain())).toBe(true);
  });
});

describe('saveRichGraph', () => {
  it('writes v2 and mirrors v1 for a graph without slots', () => {
    expect(saveRichGraph(plain())).toBe(true);
    expect(read(V2)).toMatchObject({ version: 2 });
    expect(read(V1)).toMatchObject({ version: 1 });
    expect(read(V1).savedAt).toBe(read(V2).savedAt);
    expect(read(V1).graph).toEqual(plain());
  });

  it('writes only v2 for a graph with slots and leaves v1 as it was', () => {
    const old = JSON.stringify({ version: 1, savedAt: '2026-01-01T00:00:00.000Z', graph: plain() });
    localStorage.setItem(V1, old);
    expect(saveRichGraph(withSlot())).toBe(true);
    expect(localStorage.getItem(V1)).toBe(old);
    expect(read(V2).graph.target).toBe('c7');
    expect(loadRichGraph()?.target).toBe('c7');
  });

  it('keeps a v1 build from seeing slot data: v1 never holds a slot', () => {
    saveRichGraph(plain());
    saveRichGraph(withSlot());
    expect(JSON.stringify(read(V1))).not.toContain('"target"');
  });

  it('does not touch any key when a v2 write hits the quota', () => {
    saveRichGraph(plain());
    const before = { v1: localStorage.getItem(V1), v2: localStorage.getItem(V2) };
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    expect(saveRichGraph({ ...plain(), description: 'changed' })).toBe(false);
    expect({ v1: localStorage.getItem(V1), v2: localStorage.getItem(V2) }).toEqual(before);
  });

  it('still succeeds when only the v1 mirror hits the quota', () => {
    const set = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === V1) throw new DOMException('Quota exceeded', 'QuotaExceededError');
      set.call(this, key, value);
    });
    expect(saveRichGraph(plain())).toBe(true);
    expect(localStorage.getItem(V2)).not.toBeNull();
  });

  it('migrates a v1 diagram on its first save: v2 appears, v1 stays', () => {
    put(V1, { version: 1, savedAt: '2026-01-01T00:00:00.000Z', graph: plain() });
    const graph = loadRichGraph()!;
    expect(saveRichGraph({ ...graph, description: 'edited' })).toBe(true);
    expect(read(V2).graph.description).toBe('edited');
    expect(read(V1).graph.description).toBe('edited');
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
  ])('is not shown, saved over or cleared (%s)', (_name, arrange) => {
    localStorage.setItem(V1, JSON.stringify({ version: 1, savedAt: 'a', graph: plain() }));
    arrange();
    const snapshot = Object.fromEntries(Object.entries(localStorage));

    expect(loadRichGraph()).toBeNull();
    expect(isRichGraphWriteBlocked()).toBe(true);
    expect(saveRichGraph(plain())).toBe(false);
    clearRichGraph();

    expect(Object.fromEntries(Object.entries(localStorage))).toEqual(snapshot);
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
});

describe('clearRichGraph', () => {
  it('removes v2 and v1, so the old diagram does not come back', () => {
    saveRichGraph(plain());
    clearRichGraph();
    expect(localStorage.getItem(V2)).toBeNull();
    expect(localStorage.getItem(V1)).toBeNull();
    expect(loadRichGraph()).toBeNull();
  });
});
