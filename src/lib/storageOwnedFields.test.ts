import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RichGraph } from './richGraphSchema';
import { getLatestGraphSnapshot, pushGraphSnapshot } from './graphSnapshotStorage';
import { loadRichGraph } from './richGraphStorage';
import { exportWorkspace, importWorkspace, listDiagrams, markTabStale, resetPageState, scopedKey } from './workspace';
import v040 from './fixtures/storage/v0.4.0-graphs.json';

// A browser that last ran v0.4.0 holds graphs with the message roots in `definitions.roots` and the
// references in `ext`. They are migrated to the first-class fields when read, and written back once.

const V2 = 'bpmn-studio.richGraph.v2';
const SNAPSHOTS = 'bpmn-studio.graphSnapshots.v2';
const SAVED_AT = '2026-02-03T04:05:06.000Z';
const oldGraph = (name = 'c7/standard-fields.bpmn') => RichGraph.parse((v040 as unknown as Record<string, unknown>)[name]);
const record = (graph: unknown) => JSON.stringify({ version: 2, savedAt: SAVED_AT, graph });
const stored = () => JSON.parse(localStorage.getItem(V2)!);

beforeEach(() => {
  localStorage.clear();
  resetPageState();
});
afterEach(() => vi.restoreAllMocks());

describe('loadRichGraph', () => {
  it.each(['c7/standard-fields.bpmn', 'c8/standard-fields.bpmn'])('%s: shows the migrated graph and saves it back under the same savedAt', (name) => {
    localStorage.setItem(V2, record(oldGraph(name)));
    const graph = loadRichGraph()!;
    expect(graph.messages?.map((root) => root.id)).toEqual(['Message_1', 'Message_2']);
    expect(graph.definitions).toBeUndefined();
    expect(graph.elements.find((element) => element.id === 'S')?.ref).toBe('Message_1');
    expect(stored()).toEqual({ version: 2, savedAt: SAVED_AT, graph });
  });

  it('writes nothing at the next load, nor for a graph that needs no migration', () => {
    localStorage.setItem(V2, record(oldGraph()));
    loadRichGraph();
    const set = vi.spyOn(Storage.prototype, 'setItem');
    loadRichGraph();
    expect(set).not.toHaveBeenCalled();
    localStorage.setItem(V2, record(oldGraph('c8/simple.bpmn')));
    set.mockClear();
    loadRichGraph();
    expect(set).not.toHaveBeenCalled();
  });

  it('still shows the migrated graph when the write-back is refused, and keeps the stored record', () => {
    localStorage.setItem(V2, record(oldGraph()));
    const before = localStorage.getItem(V2);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    expect(loadRichGraph()?.messages).toHaveLength(2);
    expect(localStorage.getItem(V2)).toBe(before);
  });

  it('does not write from a tab another tab took over', () => {
    localStorage.setItem(V2, record(oldGraph()));
    const before = localStorage.getItem(V2);
    markTabStale();
    expect(loadRichGraph()?.messages).toHaveLength(2);
    expect(localStorage.getItem(V2)).toBe(before);
  });
});

describe('snapshots', () => {
  it('come back migrated and are written back', () => {
    const entry = { version: 2, id: 'snap-1', savedAt: SAVED_AT, label: 'old', xml: '<xml/>', graph: oldGraph() };
    localStorage.setItem(SNAPSHOTS, JSON.stringify({ version: 2, snapshots: [entry] }));
    const snapshot = getLatestGraphSnapshot()!;
    expect(snapshot.graph.messages).toHaveLength(2);
    expect(snapshot.graph.definitions).toBeUndefined();
    expect(JSON.parse(localStorage.getItem(SNAPSHOTS)!).snapshots[0].graph).toEqual(snapshot.graph);
    const set = vi.spyOn(Storage.prototype, 'setItem');
    getLatestGraphSnapshot();
    expect(set).not.toHaveBeenCalled();
  });

  it('keep what pushGraphSnapshot stored', () => {
    const graph = RichGraph.parse({ ...oldGraph('c8/simple.bpmn') });
    pushGraphSnapshot({ graph, xml: '<xml/>', label: 'now' });
    expect(getLatestGraphSnapshot()?.graph).toEqual(graph);
  });
});

describe('backup', () => {
  it('imports a v0.4.0 backup with its graph migrated', () => {
    const backup = JSON.stringify({
      app: 'bpmn-ai-studio',
      version: 2,
      exportedAt: 'x',
      diagrams: [{ name: 'Old', richGraph: oldGraph('c8/standard-fields.bpmn'), chat: [] }],
    });
    expect(importWorkspace(backup)).toEqual({ imported: 1, skipped: 0 });
    const key = scopedKey(V2, listDiagrams().at(-1)!.id);
    const { graph } = JSON.parse(localStorage.getItem(key)!);
    expect(graph.messages).toHaveLength(2);
    expect(graph.definitions).toBeUndefined();
    expect(graph.meta).toEqual(oldGraph('c8/standard-fields.bpmn').meta);
  });

  it('exports the migrated graph', () => {
    localStorage.setItem(V2, record(oldGraph()));
    expect(JSON.parse(exportWorkspace()).diagrams[0].richGraph.messages).toHaveLength(2);
  });
});
