import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RichGraph } from './richGraphSchema';
import {
  clearGraphSnapshots,
  countGraphSnapshots,
  getLatestGraphSnapshot,
  pushGraphSnapshot,
  removeLatestGraphSnapshot,
} from './graphSnapshotStorage';
import { blackBoxGraph } from './testing/blackBoxGraph';
import { resetPageState } from './workspace';

const V1 = 'bpmn-studio.graphSnapshots.v1';
const V2 = 'bpmn-studio.graphSnapshots.v2';
const plain = () => blackBoxGraph();
const withSlot = (): RichGraph => ({ ...plain(), target: 'c7', docAttrs: { attrs: { 'modeler:executionPlatform': 'Camunda Platform' } } });
const v1Entry = (label: string) => ({ version: 1, id: `old-${label}`, savedAt: '2026-01-01T00:00:00.000Z', label, xml: '<xml/>', graph: plain() });

beforeEach(() => {
  localStorage.clear();
  resetPageState();
});
afterEach(() => vi.restoreAllMocks());

describe('graphSnapshotStorage v2', () => {
  it('writes v2 and never touches v1', () => {
    const old = JSON.stringify({ version: 1, snapshots: [v1Entry('a')] });
    localStorage.setItem(V1, old);
    pushGraphSnapshot({ graph: plain(), xml: '<xml>new</xml>', label: 'new' });
    expect(localStorage.getItem(V1)).toBe(old);
    expect(JSON.parse(localStorage.getItem(V2)!)).toMatchObject({ version: 2 });
  });

  it('carries the v1 history into v2 on the first push', () => {
    localStorage.setItem(V1, JSON.stringify({ version: 1, snapshots: [v1Entry('a'), v1Entry('b')] }));
    expect(countGraphSnapshots()).toBe(2);
    pushGraphSnapshot({ graph: plain(), xml: '<xml>new</xml>', label: 'c' });
    const stored = JSON.parse(localStorage.getItem(V2)!);
    expect(stored.snapshots.map((s: { label: string }) => s.label)).toEqual(['a', 'b', 'c']);
    expect(stored.snapshots.map((s: { version: number }) => s.version)).toEqual([1, 1, 2]);
  });

  it('ignores v1 once v2 exists, even when v2 is empty', () => {
    localStorage.setItem(V1, JSON.stringify({ version: 1, snapshots: [v1Entry('a')] }));
    pushGraphSnapshot({ graph: plain(), xml: '<xml>x</xml>' });
    removeLatestGraphSnapshot();
    removeLatestGraphSnapshot();
    expect(countGraphSnapshots()).toBe(0);
  });

  it('keeps every slot of the graph in a snapshot', () => {
    pushGraphSnapshot({ graph: withSlot(), xml: '<xml>slots</xml>' });
    expect(getLatestGraphSnapshot()?.graph).toEqual(withSlot());
  });

  it('clearing removes v2 and v1', () => {
    localStorage.setItem(V1, JSON.stringify({ version: 1, snapshots: [v1Entry('a')] }));
    pushGraphSnapshot({ graph: plain(), xml: '<xml>x</xml>' });
    clearGraphSnapshots();
    expect(localStorage.getItem(V1)).toBeNull();
    expect(localStorage.getItem(V2)).toBeNull();
  });

  it('drops a corrupt v2 record but keeps v1, then reads v1', () => {
    localStorage.setItem(V2, '{broken');
    const old = JSON.stringify({ version: 1, snapshots: [v1Entry('a')] });
    localStorage.setItem(V1, old);
    expect(countGraphSnapshots()).toBe(1);
    expect(localStorage.getItem(V2)).toBeNull();
    expect(localStorage.getItem(V1)).toBe(old);
  });

  it('falls back to the newest snapshot when the quota is hit', () => {
    pushGraphSnapshot({ graph: plain(), xml: '<xml>one</xml>', label: 'one' });
    const set = Storage.prototype.setItem;
    let calls = 0;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      calls += 1;
      if (calls === 1) throw new DOMException('Quota exceeded', 'QuotaExceededError');
      set.call(this, key, value);
    });
    pushGraphSnapshot({ graph: plain(), xml: '<xml>two</xml>', label: 'two' });
    expect(countGraphSnapshots()).toBe(1);
    expect(getLatestGraphSnapshot()?.label).toBe('two');
  });
});
