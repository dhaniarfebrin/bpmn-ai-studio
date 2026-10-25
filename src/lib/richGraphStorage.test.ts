import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RichGraph } from './richGraphSchema';
import { saveRichGraph } from './richGraphStorage';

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
});
