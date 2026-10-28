import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveChatMessages } from '@/features/chat/chatHistoryStorage';
import { clearCanvasDraft, saveCanvasDraftIfManual } from './canvasDraftStorage';
import { clearGraphSnapshots, countGraphSnapshots, pushGraphSnapshot } from './graphSnapshotStorage';
import { clearRichGraph, saveRichGraph } from './richGraphStorage';
import type { RichGraph } from './richGraphSchema';
import { watchOtherTabs } from './tabSync';
import {
  createDiagram,
  getPageDiagramId,
  isTabStale,
  markTabStale,
  onTabStale,
  resetPageState,
  scopedKey,
  setActiveDiagramId,
} from './workspace';

const now = '2026-01-01T00:00:00.000Z';
const graph: RichGraph = {
  version: 1,
  description: 'Stale test',
  meta: { createdAt: now, updatedAt: now, originalPrompt: 'test', editHistory: [] },
  process: { id: 'P', name: 'P', kind: 'process' },
  elements: [{ id: 'S', type: 'bpmn:StartEvent', name: 'Start' }],
  flows: [],
};

beforeEach(() => {
  localStorage.clear();
  resetPageState();
});
afterEach(() => resetPageState());

describe('page diagram id', () => {
  it('stays on the diagram the page started on when another tab switches', () => {
    const other = createDiagram('Other');
    expect(getPageDiagramId()).toBe('default');
    setActiveDiagramId(other.id); // what another tab does
    expect(getPageDiagramId()).toBe('default');
    expect(scopedKey('k')).toBe('k');
    expect(scopedKey('k', other.id)).toBe(`k@${other.id}`);
  });

  it('writes land on the page diagram, not the currently active one', () => {
    const other = createDiagram('Other');
    expect(getPageDiagramId()).toBe('default');
    setActiveDiagramId(other.id);
    expect(saveRichGraph(graph)).toBe(true);
    saveChatMessages([{ role: 'user', display: 'hi', payload: 'hi' }]);
    expect(localStorage.getItem('bpmn-studio.richGraph.v1')).toContain('"id":"S"');
    expect(localStorage.getItem('bpmn-studio.chat.v1')).toContain('hi');
    expect(localStorage.getItem(scopedKey('bpmn-studio.richGraph.v1', other.id))).toBeNull();
    expect(localStorage.getItem(scopedKey('bpmn-studio.chat.v1', other.id))).toBeNull();
  });
});

describe('stale tab gate', () => {
  it('notifies listeners once and reports stale', () => {
    const listener = vi.fn();
    const off = onTabStale(listener);
    markTabStale();
    markTabStale();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(isTabStale()).toBe(true);
    off();
  });

  it('watchOtherTabs marks the tab stale', () => {
    const stop = watchOtherTabs(() => {});
    window.dispatchEvent(new StorageEvent('storage', { key: 'bpmn-studio.richGraph.v1' }));
    stop();
    expect(isTabStale()).toBe(true);
  });

  it('stops every persistent writer', () => {
    const other = createDiagram('Other');
    expect(saveRichGraph(graph)).toBe(true);
    saveChatMessages([{ role: 'user', display: 'keep', payload: 'keep' }]);
    pushGraphSnapshot({ graph, xml: '<xml/>' });
    saveCanvasDraftIfManual('<xml>draft</xml>', now);
    const before = { ...localStorage };

    markTabStale();
    setActiveDiagramId(other.id);
    const afterSwitch = { ...localStorage };

    expect(saveRichGraph({ ...graph, description: 'late' })).toBe(false);
    saveChatMessages([{ role: 'user', display: 'late', payload: 'late' }]);
    pushGraphSnapshot({ graph: { ...graph, description: 'late' }, xml: '<xml>late</xml>' });
    expect(saveCanvasDraftIfManual('<xml>late</xml>', now)).toBe(false);
    clearRichGraph();
    clearCanvasDraft();
    clearGraphSnapshots();

    expect({ ...localStorage }).toEqual(afterSwitch);
    expect(countGraphSnapshots()).toBe(1);
    expect(before['bpmn-studio.richGraph.v1']).toBe(afterSwitch['bpmn-studio.richGraph.v1']);
  });
});
