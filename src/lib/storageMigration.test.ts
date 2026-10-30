import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RichGraph } from './richGraphSchema';
import fixture from './fixtures/storage/v0.3.1.json';
import { loadChatMessages } from '../features/chat/chatHistoryStorage';
import { isArrangedByHand } from './arrangedByHand';
import { loadCanvasDraft } from './canvasDraftStorage';
import { countGraphSnapshots, getLatestGraphSnapshot, pushGraphSnapshot } from './graphSnapshotStorage';
import { loadRichGraph, saveRichGraph } from './richGraphStorage';
import { storageMigrationFailures } from './storageMigrate';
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
const SECOND = 'd9k2x1ab';
const GRAPH_V1 = ['bpmn-studio.richGraph.v1', `bpmn-studio.richGraph.v1@${SECOND}`];
const GRAPH_V2 = ['bpmn-studio.richGraph.v2', `bpmn-studio.richGraph.v2@${SECOND}`];
const SNAP_V1 = 'bpmn-studio.graphSnapshots.v1';
const SNAP_V2 = 'bpmn-studio.graphSnapshots.v2';
// Keys that have no v2: chat, canvas draft, arranged flag and the workspace index.
const UNCHANGED = Object.keys(stored).filter((key) => /chat|canvasDraft|arranged|workspace/.test(key));
const graph = (): RichGraph => (stored[GRAPH_V1[0]] as { graph: RichGraph }).graph;
const secondGraph = (): RichGraph => (stored[GRAPH_V1[1]] as { graph: RichGraph }).graph;
const dump = () => Object.fromEntries(Object.entries(localStorage));

beforeEach(() => {
  localStorage.clear();
  resetPageState();
  for (const [key, value] of Object.entries(stored)) {
    localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
  }
});
afterEach(() => vi.restoreAllMocks());

describe('a v0.3.1 browser opened by this build', () => {
  it('has every diagram in v2 after load, and no v1 key left', () => {
    expect(loadRichGraph()).toEqual(graph());

    expect(JSON.parse(localStorage.getItem(GRAPH_V2[0])!)).toEqual({
      version: 2,
      savedAt: '2026-05-02T09:30:00.000Z',
      graph: graph(),
    });
    // The diagram that is not open is migrated too.
    expect(JSON.parse(localStorage.getItem(GRAPH_V2[1])!).graph).toEqual(secondGraph());
    expect(JSON.parse(localStorage.getItem(SNAP_V2)!)).toMatchObject({ version: 2 });
    expect(JSON.parse(localStorage.getItem(SNAP_V2)!).snapshots).toHaveLength(1);
    expect(Object.keys(dump()).filter((key) => /\.v1(@|$)/.test(key) && /richGraph|graphSnapshots/.test(key))).toEqual([]);
    expect(localStorage.getItem(SNAP_V1)).toBeNull();
    expect(storageMigrationFailures()).toBe(0);
  });

  it('keeps everything else byte for byte and everything usable', () => {
    const before = dump();
    loadRichGraph();
    for (const key of UNCHANGED) expect(localStorage.getItem(key), key).toBe(before[key]);

    expect(listDiagrams().map((d) => d.name)).toEqual(['Order process', 'Refund']);
    expect(loadChatMessages()).toHaveLength(4);
    expect(loadCanvasDraft(graph().meta.updatedAt)).toContain('Order received');
    expect(isArrangedByHand()).toBe(true);
    expect(countGraphSnapshots()).toBe(1);
    expect(getLatestGraphSnapshot()?.label).toBe('Model an order process between a customer and a shop');
  });

  it('loads the second diagram from its own scoped v2 key', () => {
    loadRichGraph();
    setActiveDiagramId(SECOND);
    resetPageState();
    expect(getActiveDiagramName()).toBe('Refund');
    expect(loadRichGraph()).toEqual(secondGraph());
    expect(loadChatMessages()).toHaveLength(1);
  });

  it('migrates once: a second load changes nothing', () => {
    loadRichGraph();
    const after = dump();
    loadRichGraph();
    expect(dump()).toEqual(after);
  });

  it('keeps all v1 keys, shows the diagram and reports a failure when v2 cannot be written', () => {
    const before = dump();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    expect(loadRichGraph()).toEqual(graph());
    for (const key of [...GRAPH_V1, SNAP_V1]) expect(localStorage.getItem(key), key).toBe(before[key]);
    for (const key of [...GRAPH_V2, SNAP_V2]) expect(localStorage.getItem(key), key).toBeNull();
    expect(storageMigrationFailures()).toBe(3);
    expect(countGraphSnapshots()).toBe(1);
  });

  it('retries on the next load once there is room, and loses nothing', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    loadRichGraph();
    spy.mockRestore();
    expect(loadRichGraph()).toEqual(graph());
    expect(storageMigrationFailures()).toBe(0);
    expect(localStorage.getItem(GRAPH_V1[0])).toBeNull();
    expect(JSON.parse(localStorage.getItem(GRAPH_V2[1])!).graph).toEqual(secondGraph());
  });

  it('saves v2 only after the move, with or without a v2 slot', () => {
    expect(saveRichGraph(loadRichGraph()!)).toBe(true);
    const withSlot = { ...loadRichGraph()!, target: 'c7' as const };
    expect(saveRichGraph(withSlot)).toBe(true);
    expect(loadRichGraph()).toEqual(withSlot);
    expect(localStorage.getItem(GRAPH_V1[0])).toBeNull();
  });

  it('carries the old snapshot on and appends to it in v2', () => {
    pushGraphSnapshot({ graph: graph(), xml: '<xml>new</xml>', label: 'next' });
    expect(JSON.parse(localStorage.getItem(SNAP_V2)!).snapshots).toHaveLength(2);
  });

  it('exports a version 2 backup and this app imports it again', () => {
    loadRichGraph();
    const backup = JSON.parse(exportWorkspace());
    expect(backup.version).toBe(2);
    expect(backup.diagrams).toHaveLength(2);
    expect(backup.diagrams[0]).toMatchObject({ richGraph: graph(), canvasXml: expect.stringContaining('Order received') });
    expect(backup.diagrams[0].chat).toHaveLength(4);

    expect(importWorkspace(JSON.stringify(backup))).toEqual({ imported: 2, skipped: 0 });
    expect(listDiagrams()).toHaveLength(4);
  });
});
