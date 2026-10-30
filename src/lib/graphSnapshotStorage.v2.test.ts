import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RichGraph } from './richGraphSchema';
import {
  clearGraphSnapshots,
  countGraphSnapshots,
  getLatestGraphSnapshot,
  migrateSnapshotsV1,
  pushGraphSnapshot,
  removeLatestGraphSnapshot,
} from './graphSnapshotStorage';
import { migrateStorageV1 } from './storageMigrate';
import { blackBoxGraph } from './testing/blackBoxGraph';
import { memoryStoragePort } from './testing/memoryStoragePort';
import { resetPageState } from './workspace';

const V1 = 'bpmn-studio.graphSnapshots.v1';
const V2 = 'bpmn-studio.graphSnapshots.v2';
const plain = () => blackBoxGraph();
const withSlot = (): RichGraph => ({ ...plain(), target: 'c7', docAttrs: { attrs: { 'modeler:executionPlatform': 'Camunda Platform' } } });
const v1Entry = (label: string) => ({ version: 1, id: `old-${label}`, savedAt: '2026-01-01T00:00:00.000Z', label, xml: '<xml/>', graph: plain() });
const scope = (base: string) => base;

beforeEach(() => {
  localStorage.clear();
  resetPageState();
});
afterEach(() => vi.restoreAllMocks());

describe('graphSnapshotStorage v2', () => {
  it('writes v2 only', () => {
    pushGraphSnapshot({ graph: plain(), xml: '<xml>new</xml>', label: 'new' });
    expect(JSON.parse(localStorage.getItem(V2)!)).toMatchObject({ version: 2 });
    expect(localStorage.getItem(V1)).toBeNull();
  });

  it('keeps every slot of the graph in a snapshot', () => {
    pushGraphSnapshot({ graph: withSlot(), xml: '<xml>slots</xml>' });
    expect(getLatestGraphSnapshot()?.graph).toEqual(withSlot());
  });

  it('ignores v1 once v2 exists, even when v2 is empty', () => {
    pushGraphSnapshot({ graph: plain(), xml: '<xml>x</xml>' });
    localStorage.setItem(V1, JSON.stringify({ version: 1, snapshots: [v1Entry('a')] }));
    removeLatestGraphSnapshot();
    expect(countGraphSnapshots()).toBe(0);
  });

  it('clearing removes v2 and a leftover v1', () => {
    localStorage.setItem(V1, JSON.stringify({ version: 1, snapshots: [v1Entry('a')] }));
    pushGraphSnapshot({ graph: plain(), xml: '<xml>x</xml>' });
    clearGraphSnapshots();
    expect(localStorage.getItem(V1)).toBeNull();
    expect(localStorage.getItem(V2)).toBeNull();
  });

  it('drops a corrupt v2 record and keeps v1', () => {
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

describe('snapshot migration v1 to v2', () => {
  it('moves the v1 history to v2 at load and removes v1', () => {
    localStorage.setItem(V1, JSON.stringify({ version: 1, snapshots: [v1Entry('a'), v1Entry('b')] }));
    migrateStorageV1();
    expect(localStorage.getItem(V1)).toBeNull();
    const stored = JSON.parse(localStorage.getItem(V2)!);
    expect(stored.version).toBe(2);
    expect(stored.snapshots.map((s: { label: string }) => s.label)).toEqual(['a', 'b']);
    expect(countGraphSnapshots()).toBe(2);
    pushGraphSnapshot({ graph: plain(), xml: '<xml>new</xml>', label: 'c' });
    expect(JSON.parse(localStorage.getItem(V2)!).snapshots.map((s: { version: number }) => s.version)).toEqual([1, 1, 2]);
  });

  it('lets an existing v2 win and removes v1', () => {
    pushGraphSnapshot({ graph: plain(), xml: '<xml>x</xml>', label: 'v2' });
    localStorage.setItem(V1, JSON.stringify({ version: 1, snapshots: [v1Entry('a')] }));
    migrateStorageV1();
    expect(localStorage.getItem(V1)).toBeNull();
    expect(getLatestGraphSnapshot()?.label).toBe('v2');
  });

  it('keeps v1 when the v2 write is refused, and still shows it', () => {
    const v1 = JSON.stringify({ version: 1, snapshots: [v1Entry('a')] });
    localStorage.setItem(V1, v1);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    migrateStorageV1();
    expect(localStorage.getItem(V1)).toBe(v1);
    expect(localStorage.getItem(V2)).toBeNull();
    expect(countGraphSnapshots()).toBe(1);
  });

  it.each([
    ['broken JSON', '{broken'],
    ['an entry that fails the schema', JSON.stringify({ version: 1, snapshots: [v1Entry('a'), { version: 1, id: 'x' }] })],
  ])('leaves a v1 record with %s untouched', (_name, raw) => {
    const port = memoryStoragePort();
    port.set(V1, raw);
    expect(migrateSnapshotsV1(port, scope)).toBe('unreadable');
    expect(port.get(V1)).toBe(raw);
    expect(port.get(V2)).toBeNull();
  });

  it('touches nothing next to snapshots of a newer build', () => {
    const port = memoryStoragePort();
    port.set(V1, JSON.stringify({ version: 1, snapshots: [v1Entry('a')] }));
    port.set(V2, JSON.stringify({ version: 3, snapshots: [] }));
    const before = [...port.data];
    expect(migrateSnapshotsV1(port, scope)).toBe('blocked');
    expect([...port.data]).toEqual(before);
  });
});
