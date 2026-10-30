import { describe, expect, it } from 'vitest';
import { RichGraph } from './richGraphSchema';
import {
  GRAPH_KEY_V1,
  GRAPH_KEY_V2,
  V1_KEYS,
  V2_SLOTS,
  graphUsesV2Slots,
  hasNewerKey,
  readGraph,
  writeGraph,
} from './storageSchema';
import { blackBoxGraph } from './testing/blackBoxGraph';
import { memoryStoragePort } from './testing/memoryStoragePort';

const keysOf = (schema: unknown) => Object.keys((schema as { shape: object }).shape).sort();
const inner = (schema: unknown): unknown => {
  const s = schema as { unwrap?: () => unknown; element?: unknown };
  return s.unwrap ? inner(s.unwrap()) : (s.element ?? schema);
};
const sorted = (...lists: readonly (readonly string[])[]) => lists.flat().sort();

const ext = { attrs: { 'camunda:asyncBefore': 'true' } };
const plain = () => blackBoxGraph();
const scope = (base: string) => base;

describe('v1/v2 key tables', () => {
  const shape = RichGraph.shape;
  it.each([
    ['graph', keysOf(RichGraph)],
    ['process', keysOf(shape.process)],
    ['pool', keysOf(inner(shape.pools))],
    ['lane', keysOf(inner(shape.lanes))],
    ['element', keysOf(inner(shape.elements))],
    ['flow', keysOf(inner(shape.flows))],
  ] as const)('covers every %s key of the schema, so a new slot cannot slip past v1', (name, actual) => {
    expect(actual).toEqual(sorted(V1_KEYS[name], V2_SLOTS[name]));
  });
});

describe('graphUsesV2Slots', () => {
  it('is false for a graph with only v1 data', () => {
    expect(graphUsesV2Slots(plain())).toBe(false);
  });

  it.each([
    ['process.processId', (g: RichGraph) => ({ ...g, process: { ...g.process, processId: 'Process_A' } })],
    ['process.ext', (g: RichGraph) => ({ ...g, process: { ...g.process, ext } })],
    ['pool.processId', (g: RichGraph) => ({ ...g, pools: [{ ...g.pools![0], processId: 'Process_A' }, g.pools![1]] })],
    ['pool.processExt', (g: RichGraph) => ({ ...g, pools: [{ ...g.pools![0], processExt: ext }, g.pools![1]] })],
    ['pool.ext', (g: RichGraph) => ({ ...g, pools: [{ ...g.pools![0], ext }, g.pools![1]] })],
    ['lane.ext', (g: RichGraph) => ({ ...g, lanes: [{ ...g.lanes![0], ext }] })],
    ['element.ext', (g: RichGraph) => ({ ...g, elements: [{ ...g.elements[0], ext }, ...g.elements.slice(1)] })],
    ['flow.ext', (g: RichGraph) => ({ ...g, flows: [{ ...g.flows[0], ext }, ...g.flows.slice(1)] })],
    ['collaborationExt', (g: RichGraph) => ({ ...g, collaborationExt: ext })],
    ['definitions', (g: RichGraph) => ({ ...g, definitions: { raw: ['<a:b xmlns:a="urn:a"/>'] } })],
    ['docAttrs', (g: RichGraph) => ({ ...g, docAttrs: { attrs: { 'modeler:executionPlatform': 'Camunda Platform' } } })],
    ['target', (g: RichGraph) => ({ ...g, target: 'c7' as const })],
  ])('is true for %s', (_name, add) => {
    expect(graphUsesV2Slots(add(plain()))).toBe(true);
  });
});

describe('readGraph / writeGraph', () => {
  const slotGraph = () => ({ ...plain(), target: 'c7' as const });

  it('mirrors a graph without slots to v1 with the same savedAt', () => {
    const port = memoryStoragePort();
    writeGraph(port, scope, plain(), '2026-02-01T00:00:00.000Z');
    expect(JSON.parse(port.get(GRAPH_KEY_V2)!)).toMatchObject({ version: 2, savedAt: '2026-02-01T00:00:00.000Z' });
    expect(JSON.parse(port.get(GRAPH_KEY_V1)!)).toMatchObject({ version: 1, savedAt: '2026-02-01T00:00:00.000Z' });
  });

  it('writes v2 only for a graph with slots and leaves v1 byte for byte', () => {
    const port = memoryStoragePort();
    writeGraph(port, scope, plain(), '2026-02-01T00:00:00.000Z');
    const v1 = port.get(GRAPH_KEY_V1);
    writeGraph(port, scope, slotGraph(), '2026-02-02T00:00:00.000Z');
    expect(port.get(GRAPH_KEY_V1)).toBe(v1);
    expect(readGraph(port, scope).graph).toEqual(slotGraph());
  });

  it('reads a v1-only store and gives the same graph', () => {
    const port = memoryStoragePort();
    port.set(GRAPH_KEY_V1, JSON.stringify({ version: 1, savedAt: 'a', graph: plain() }));
    expect(readGraph(port, scope)).toEqual({ graph: plain(), savedAt: 'a', newer: false });
  });

  it('prefers v2 on a tie and the later savedAt otherwise', () => {
    const port = memoryStoragePort();
    const v1 = { ...plain(), description: 'from v1' };
    const v2 = { ...plain(), description: 'from v2' };
    port.set(GRAPH_KEY_V2, JSON.stringify({ version: 2, savedAt: '2026-01-01', graph: v2 }));
    port.set(GRAPH_KEY_V1, JSON.stringify({ version: 1, savedAt: '2026-01-01', graph: v1 }));
    expect(readGraph(port, scope).graph?.description).toBe('from v2');
    // An old tab or a rolled-back build edited after the v2 write.
    port.set(GRAPH_KEY_V1, JSON.stringify({ version: 1, savedAt: '2026-01-02', graph: v1 }));
    expect(readGraph(port, scope).graph?.description).toBe('from v1');
  });

  it('falls back to v1 when v2 cannot be parsed', () => {
    const port = memoryStoragePort();
    port.set(GRAPH_KEY_V2, '{broken');
    port.set(GRAPH_KEY_V1, JSON.stringify({ version: 1, savedAt: 'a', graph: plain() }));
    expect(readGraph(port, scope).graph).toEqual(plain());
  });

  it.each([
    ['v2 record from a higher version', GRAPH_KEY_V2, JSON.stringify({ version: 3, savedAt: 'a', graph: {} })],
    ['v1 record from a higher version', GRAPH_KEY_V1, JSON.stringify({ version: 2, savedAt: 'a', graph: {} })],
    ['a v3 key', 'bpmn-studio.richGraph.v3', '{}'],
  ])('reports %s as newer and returns no graph', (_name, key, value) => {
    const port = memoryStoragePort();
    port.set(GRAPH_KEY_V1, JSON.stringify({ version: 1, savedAt: 'a', graph: plain() }));
    port.set(key, value);
    expect(readGraph(port, scope)).toEqual({ graph: null, savedAt: null, newer: true });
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
