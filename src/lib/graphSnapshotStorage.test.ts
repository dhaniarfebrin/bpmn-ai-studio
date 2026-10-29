import { beforeEach, describe, expect, it } from 'vitest';
import type { RichGraph } from './richGraphSchema';
import {
  GRAPH_SNAPSHOT_STORAGE_KEY,
  clearGraphSnapshots,
  countGraphSnapshots,
  getLatestGraphSnapshot,
  pushGraphSnapshot,
  removeLatestGraphSnapshot,
} from './graphSnapshotStorage';

const now = '2026-01-01T00:00:00.000Z';

function graph(updatedAt = now): RichGraph {
  return {
    version: 1,
    description: 'Snapshot test',
    meta: { createdAt: now, updatedAt, originalPrompt: 'test', editHistory: [] },
    process: { id: 'P', name: 'P', kind: 'process' },
    elements: [{ id: 'S', type: 'bpmn:StartEvent', name: 'Start' }],
    flows: [],
  };
}

beforeEach(() => {
  localStorage.clear();
  clearGraphSnapshots();
});

describe('graphSnapshotStorage', () => {
  it('keeps the newest five snapshots and returns the latest', () => {
    for (let i = 0; i < 6; i += 1) {
      const updatedAt = `2026-01-01T00:00:0${i}.000Z`;
      pushGraphSnapshot({ graph: graph(updatedAt), xml: `<xml>${i}</xml>`, label: `edit ${i}` });
    }

    expect(countGraphSnapshots()).toBe(5);
    expect(getLatestGraphSnapshot()?.label).toBe('edit 5');
    expect(getLatestGraphSnapshot()?.xml).toBe('<xml>5</xml>');
  });

  it('does not duplicate the same state', () => {
    const state = { graph: graph(), xml: '<xml>same</xml>', label: 'first' };
    pushGraphSnapshot(state);
    pushGraphSnapshot(state);
    expect(countGraphSnapshots()).toBe(1);
  });

  it('removes the latest snapshot', () => {
    pushGraphSnapshot({ graph: graph(), xml: '<xml>one</xml>', label: 'one' });
    pushGraphSnapshot({ graph: graph('2026-01-02T00:00:00.000Z'), xml: '<xml>two</xml>', label: 'two' });

    expect(removeLatestGraphSnapshot()).toBe(1);
    expect(getLatestGraphSnapshot()?.label).toBe('one');
  });

  it('keeps whether the canvas was arranged by hand, and nothing when the caller does not say', () => {
    pushGraphSnapshot({ graph: graph(), xml: '<xml>a</xml>', arranged: false });
    expect(getLatestGraphSnapshot()?.arranged).toBe(false);
    pushGraphSnapshot({ graph: graph('2026-01-02T00:00:00.000Z'), xml: '<xml>b</xml>', arranged: true });
    expect(getLatestGraphSnapshot()?.arranged).toBe(true);
    pushGraphSnapshot({ graph: graph('2026-01-03T00:00:00.000Z'), xml: '<xml>c</xml>' });
    expect(getLatestGraphSnapshot()?.arranged).toBeUndefined();
  });

  it('ignores malformed or schema-invalid snapshots', () => {
    localStorage.setItem(GRAPH_SNAPSHOT_STORAGE_KEY, '{not json');
    expect(countGraphSnapshots()).toBe(0);

    localStorage.setItem(
      GRAPH_SNAPSHOT_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        snapshots: [{ version: 1, id: 'x', savedAt: now, label: '', xml: '<xml/>', graph: {} }],
      }),
    );
    expect(countGraphSnapshots()).toBe(0);
  });
});
