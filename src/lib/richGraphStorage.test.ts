import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RichGraph } from './richGraphSchema';
import { saveRichGraph } from './richGraphStorage';
import { createDiagram, listDiagrams, resetPageState, setActiveDiagramId } from './workspace';

const now = '2026-01-01T00:00:00.000Z';

function graph(): RichGraph {
  return {
    version: 1,
    description: 'Storage test',
    meta: { createdAt: now, updatedAt: now, originalPrompt: 'test', editHistory: [] },
    process: { id: 'P', name: 'P', kind: 'process' },
    elements: [{ id: 'S', type: 'bpmn:StartEvent', name: 'Start' }],
    flows: [],
  };
}

beforeEach(() => {
  localStorage.clear();
  resetPageState();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('richGraphStorage', () => {
  it('returns false instead of throwing when storage is full', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });

    expect(saveRichGraph(graph())).toBe(false);
  });

  it('returns true after a successful write', () => {
    expect(saveRichGraph(graph())).toBe(true);
    expect(localStorage.getItem('bpmn-studio.richGraph.v1')).toContain('"id":"S"');
  });

  it('writes to the active diagram key and bumps its updatedAt', () => {
    const { id } = createDiagram('X');
    setActiveDiagramId(id);
    resetPageState();
    const before = listDiagrams().find((d) => d.id === id)!.updatedAt;
    vi.useFakeTimers().setSystemTime(new Date('2030-01-01T00:00:00.000Z'));
    try {
      expect(saveRichGraph(graph())).toBe(true);
    } finally {
      vi.useRealTimers();
    }
    expect(localStorage.getItem(`bpmn-studio.richGraph.v1@${id}`)).toContain('"id":"S"');
    expect(localStorage.getItem('bpmn-studio.richGraph.v1')).toBeNull();
    const after = listDiagrams().find((d) => d.id === id)!.updatedAt;
    expect(after).toBe('2030-01-01T00:00:00.000Z');
    expect(after).not.toBe(before);
  });

  it('does not touch updatedAt when the write fails', () => {
    const { id } = createDiagram('X');
    setActiveDiagramId(id);
    resetPageState();
    const before = listDiagrams().find((d) => d.id === id)!.updatedAt;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    expect(saveRichGraph(graph())).toBe(false);
    vi.restoreAllMocks();
    expect(listDiagrams().find((d) => d.id === id)!.updatedAt).toBe(before);
  });
});
