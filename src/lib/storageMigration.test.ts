import { beforeEach, describe, expect, it } from 'vitest';
import type { RichGraph } from './richGraphSchema';
import fixture from './fixtures/storage/v0.3.1.json';
import { loadChatMessages } from '../features/chat/chatHistoryStorage';
import { isArrangedByHand } from './arrangedByHand';
import { loadCanvasDraft } from './canvasDraftStorage';
import { countGraphSnapshots, getLatestGraphSnapshot, pushGraphSnapshot } from './graphSnapshotStorage';
import { loadRichGraph, saveRichGraph } from './richGraphStorage';
import {
  exportWorkspace,
  getActiveDiagramName,
  importWorkspace,
  listDiagrams,
  resetPageState,
  setActiveDiagramId,
} from './workspace';

// What a v0.3.1 browser holds: the localStorage of a user who has two diagrams, a chat, a manual
// canvas draft, one snapshot and the "arranged by hand" flag. Strings are stored raw, the rest as JSON.
const stored = fixture as Record<string, unknown>;
const V1 = 'bpmn-studio.richGraph.v1';
const V2 = 'bpmn-studio.richGraph.v2';
const SNAP2 = 'bpmn-studio.graphSnapshots.v2';
const graph = (): RichGraph => (stored[V1] as { graph: RichGraph }).graph;
const dump = () => Object.fromEntries(Object.entries(localStorage));

beforeEach(() => {
  localStorage.clear();
  resetPageState();
  for (const [key, value] of Object.entries(stored)) {
    localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
  }
});

describe('a v0.3.1 browser opened by this build', () => {
  it('loads every part of it and writes nothing while only reading', () => {
    const before = dump();

    expect(loadRichGraph()).toEqual(graph());
    expect(listDiagrams().map((d) => d.name)).toEqual(['Order process', 'Refund']);
    expect(loadChatMessages()).toHaveLength(4);
    expect(loadCanvasDraft(graph().meta.updatedAt)).toContain('Order received');
    expect(isArrangedByHand()).toBe(true);
    expect(countGraphSnapshots()).toBe(1);
    expect(getLatestGraphSnapshot()?.label).toBe('Model an order process between a customer and a shop');

    expect(dump()).toEqual(before);
  });

  it('loads the second diagram from its own scoped keys', () => {
    setActiveDiagramId('d9k2x1ab');
    resetPageState();
    expect(getActiveDiagramName()).toBe('Refund');
    expect(loadRichGraph()?.process.name).toBe('Refund');
    expect(loadChatMessages()).toHaveLength(1);
  });

  it('keeps writing v1 next to v2 for a graph that has no v2 slot, and loses nothing', () => {
    const before = dump();
    expect(saveRichGraph(loadRichGraph()!)).toBe(true);

    expect(JSON.parse(localStorage.getItem(V2)!)).toMatchObject({ version: 2, graph: graph() });
    expect(JSON.parse(localStorage.getItem(V1)!)).toMatchObject({ version: 1, graph: graph() });
    // Everything else is as it was: only the two graph keys and the workspace index timestamp moved.
    const after = dump();
    const moved = Object.keys(after).filter((key) => after[key] !== before[key]);
    expect(moved.sort()).toEqual([V1, V2, 'bpmn-studio.workspace.v1'].sort());
    expect(loadRichGraph()).toEqual(graph());
  });

  it('saves to v2 only, with v1 byte for byte, once the graph uses a v2 slot', () => {
    const v1 = localStorage.getItem(V1);
    const next = { ...loadRichGraph()!, target: 'c7' as const, process: { ...graph().process, processId: 'Process_Order' } };
    expect(saveRichGraph(next)).toBe(true);

    expect(localStorage.getItem(V1)).toBe(v1);
    expect(loadRichGraph()).toEqual(next);
    expect(JSON.parse(localStorage.getItem(V2)!).graph.target).toBe('c7');
  });

  it('carries the old snapshot into v2 and leaves its v1 record alone', () => {
    const v1 = localStorage.getItem('bpmn-studio.graphSnapshots.v1');
    pushGraphSnapshot({ graph: graph(), xml: '<xml>new</xml>', label: 'next' });
    expect(JSON.parse(localStorage.getItem(SNAP2)!).snapshots).toHaveLength(2);
    expect(localStorage.getItem('bpmn-studio.graphSnapshots.v1')).toBe(v1);
  });

  it('exports a v1 backup an older app accepts, and this app imports it again', () => {
    const backup = JSON.parse(exportWorkspace());
    expect(backup.version).toBe(1);
    expect(backup.diagrams).toHaveLength(2);
    expect(backup.diagrams[0]).toMatchObject({ richGraph: graph(), canvasXml: expect.stringContaining('Order received') });
    expect(backup.diagrams[0].chat).toHaveLength(4);

    expect(importWorkspace(JSON.stringify(backup))).toEqual({ imported: 2, skipped: 0 });
    expect(listDiagrams()).toHaveLength(4);
  });
});
