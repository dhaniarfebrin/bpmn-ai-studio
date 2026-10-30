import { describe, expect, it } from 'vitest';
import { GRAPH_KEY_V1, GRAPH_KEY_V2, hasNewerKey, migrateGraphV1, readGraph, writeGraph } from './storageSchema';
import { blackBoxGraph } from './testing/blackBoxGraph';
import { memoryStoragePort } from './testing/memoryStoragePort';

const plain = () => blackBoxGraph();
const scope = (base: string) => base;
const v1Record = (savedAt = 'a', graph = plain()) => JSON.stringify({ version: 1, savedAt, graph });
const v2Record = (savedAt = 'a', graph = plain()) => JSON.stringify({ version: 2, savedAt, graph });

describe('writeGraph', () => {
  it('writes v2 only, whatever the graph holds', () => {
    const port = memoryStoragePort();
    writeGraph(port, scope, plain(), '2026-02-01T00:00:00.000Z');
    writeGraph(port, scope, { ...plain(), target: 'c7' }, '2026-02-02T00:00:00.000Z');
    expect([...port.data.keys()]).toEqual([GRAPH_KEY_V2]);
    expect(JSON.parse(port.get(GRAPH_KEY_V2)!)).toMatchObject({ version: 2, savedAt: '2026-02-02T00:00:00.000Z' });
    expect(readGraph(port, scope).graph?.target).toBe('c7');
  });
});

describe('readGraph', () => {
  it('reads v2', () => {
    const port = memoryStoragePort();
    port.set(GRAPH_KEY_V2, v2Record('b'));
    expect(readGraph(port, scope)).toEqual({ graph: plain(), savedAt: 'b', newer: false });
  });

  it('never prefers v1: a readable v2 wins even when v1 is later', () => {
    const port = memoryStoragePort();
    port.set(GRAPH_KEY_V2, v2Record('2026-01-01', { ...plain(), description: 'from v2' }));
    port.set(GRAPH_KEY_V1, v1Record('2026-09-09', { ...plain(), description: 'from v1' }));
    expect(readGraph(port, scope).graph?.description).toBe('from v2');
  });

  it('shows a v1 record only while v2 is missing or unreadable (its migration was refused)', () => {
    const port = memoryStoragePort();
    port.set(GRAPH_KEY_V1, v1Record());
    expect(readGraph(port, scope).graph).toEqual(plain());
    port.set(GRAPH_KEY_V2, '{broken');
    expect(readGraph(port, scope).graph).toEqual(plain());
  });

  it.each([
    ['a v2 record from a higher version', GRAPH_KEY_V2, JSON.stringify({ version: 3, savedAt: 'a', graph: {} })],
    ['a v3 key', 'bpmn-studio.richGraph.v3', '{}'],
  ])('reports %s as newer and returns no graph', (_name, key, value) => {
    const port = memoryStoragePort();
    port.set(GRAPH_KEY_V1, v1Record());
    port.set(key, value);
    expect(readGraph(port, scope)).toEqual({ graph: null, savedAt: null, newer: true });
  });
});

describe('migrateGraphV1', () => {
  it('does nothing without a v1 record', () => {
    const port = memoryStoragePort();
    expect(migrateGraphV1(port, scope)).toBe('none');
    expect(port.data.size).toBe(0);
  });

  it('moves v1 to v2 with its savedAt and removes v1', () => {
    const port = memoryStoragePort();
    port.set(GRAPH_KEY_V1, v1Record('2026-01-01'));
    expect(migrateGraphV1(port, scope)).toBe('migrated');
    expect(port.get(GRAPH_KEY_V1)).toBeNull();
    expect(readGraph(port, scope)).toEqual({ graph: plain(), savedAt: '2026-01-01', newer: false });
  });

  it('lets an existing v2 win and removes v1', () => {
    const port = memoryStoragePort();
    const v2 = v2Record('2026-01-01', { ...plain(), description: 'from v2' });
    port.set(GRAPH_KEY_V2, v2);
    port.set(GRAPH_KEY_V1, v1Record('2026-09-09', { ...plain(), description: 'from v1' }));
    expect(migrateGraphV1(port, scope)).toBe('v2-won');
    expect(port.get(GRAPH_KEY_V2)).toBe(v2);
    expect(port.get(GRAPH_KEY_V1)).toBeNull();
  });

  it('keeps v1 when the v2 write is refused', () => {
    const v1 = v1Record();
    const port = memoryStoragePort(GRAPH_KEY_V1.length + v1.length + 5);
    port.set(GRAPH_KEY_V1, v1);
    expect(migrateGraphV1(port, scope)).toBe('failed');
    expect(port.get(GRAPH_KEY_V1)).toBe(v1);
    expect(port.get(GRAPH_KEY_V2)).toBeNull();
  });

  it.each([
    ['broken JSON', '{broken'],
    ['a graph that fails the schema', JSON.stringify({ version: 1, savedAt: 'a', graph: { nope: true } })],
    ['a record from a higher version', JSON.stringify({ version: 2, savedAt: 'a', graph: {} })],
  ])('leaves v1 alone when it holds %s', (_name, raw) => {
    const port = memoryStoragePort();
    port.set(GRAPH_KEY_V1, raw);
    expect(migrateGraphV1(port, scope)).toBe('unreadable');
    expect(port.get(GRAPH_KEY_V1)).toBe(raw);
    expect(port.get(GRAPH_KEY_V2)).toBeNull();
  });

  it.each([
    ['an unreadable v2', GRAPH_KEY_V2, '{broken'],
    ['a v2 from a higher version', GRAPH_KEY_V2, JSON.stringify({ version: 3, savedAt: 'a', graph: {} })],
    ['a v3 key', 'bpmn-studio.richGraph.v3', '{}'],
  ])('touches nothing next to %s', (_name, key, value) => {
    const port = memoryStoragePort();
    port.set(GRAPH_KEY_V1, v1Record());
    port.set(key, value);
    const before = [...port.data];
    expect(migrateGraphV1(port, scope)).toBe('blocked');
    expect([...port.data]).toEqual(before);
  });
});

describe('hasNewerKey', () => {
  it('matches the same diagram scope at a higher version only', () => {
    const port = memoryStoragePort();
    port.set('bpmn-studio.richGraph.v3@d1', '{}');
    expect(hasNewerKey(port, GRAPH_KEY_V2, `${GRAPH_KEY_V2}@d1`)).toBe(true);
    expect(hasNewerKey(port, GRAPH_KEY_V2, GRAPH_KEY_V2)).toBe(false);
    expect(hasNewerKey(port, GRAPH_KEY_V2, `${GRAPH_KEY_V2}@d2`)).toBe(false);
    port.set('bpmn-studio.chat.v9', '[]');
    expect(hasNewerKey(port, GRAPH_KEY_V2, GRAPH_KEY_V2)).toBe(false);
  });
});
