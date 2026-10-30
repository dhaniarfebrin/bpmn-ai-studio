import { RichGraph, type RichGraph as RichGraphType } from './richGraphSchema';
import type { StoragePort } from './storagePort';

// Storage schema versions.
// v1: bpmn-studio.richGraph.v1 / graphSnapshots.v1, written by v0.3.x. Its zod schema strips unknown keys.
// v2: bpmn-studio.richGraph.v2 / graphSnapshots.v2, copy-on-write next to v1. v1 keys are never deleted
//     (rollback and an old tab still read them); only an explicit reset or diagram delete removes them.
// A record whose version, or whose key version, is above what this build knows is never read or written.
export const GRAPH_KEY_V1 = 'bpmn-studio.richGraph.v1';
export const GRAPH_KEY_V2 = 'bpmn-studio.richGraph.v2';
export const SNAPSHOT_KEY_V1 = 'bpmn-studio.graphSnapshots.v1';
export const SNAPSHOT_KEY_V2 = 'bpmn-studio.graphSnapshots.v2';
export const SCHEMA_VERSION = 2;

// Keys a v1 build knows (and keeps). Anything else in the schema is a v2 slot: a v1 build would
// drop it silently, so a graph that uses one is written to v2 only. storageSchema.test.ts fails when
// the schema gains a key that is in neither table.
export const V1_KEYS = {
  graph: ['version', 'description', 'meta', 'process', 'pools', 'lanes', 'elements', 'flows'],
  process: ['id', 'name', 'kind', 'goal'],
  pool: ['id', 'name', 'role', 'description', 'blackBox'],
  lane: ['id', 'name', 'order', 'poolId', 'parentLaneId', 'role', 'responsibilities'],
  element: [
    'id', 'type', 'name', 'label', 'laneId', 'description', 'attributes', 'eventDefinition', 'timer', 'loop',
    'text', 'linkName', 'group', 'subprocessId', 'calledElement', 'isForCompensation', 'triggeredByEvent',
    'transaction', 'attachedTo', 'cancelActivity', 'layout',
  ],
  flow: ['id', 'from', 'to', 'kind', 'label', 'condition', 'default', 'description'],
} as const;

export const V2_SLOTS = {
  graph: ['collaborationExt', 'definitions', 'docAttrs', 'target'],
  process: ['processId', 'ext'],
  pool: ['processId', 'processExt', 'ext'],
  lane: ['ext'],
  element: ['ext'],
  flow: ['ext'],
} as const;

type Bag = Record<string, unknown>;
const uses = (item: unknown, keys: readonly string[]) => keys.some((key) => (item as Bag)[key] !== undefined);

/** True when the graph holds data a v1 build would strip: it must not be written to a v1 key. */
export function graphUsesV2Slots(graph: RichGraphType): boolean {
  return (
    uses(graph, V2_SLOTS.graph) ||
    uses(graph.process, V2_SLOTS.process) ||
    (graph.pools ?? []).some((pool) => uses(pool, V2_SLOTS.pool)) ||
    (graph.lanes ?? []).some((lane) => uses(lane, V2_SLOTS.lane)) ||
    graph.elements.some((element) => uses(element, V2_SLOTS.element)) ||
    graph.flows.some((flow) => uses(flow, V2_SLOTS.flow))
  );
}

type GraphRecord = { version: number; savedAt: string; graph: RichGraphType };
type Parsed = 'absent' | 'newer' | 'unreadable' | GraphRecord;

function parseGraphRecord(raw: string | null, known: number): Parsed {
  if (!raw) return 'absent';
  try {
    const parsed = JSON.parse(raw) as { version?: unknown; savedAt?: unknown; graph?: unknown };
    if (typeof parsed.version === 'number' && parsed.version > known) return 'newer';
    if (parsed.version !== known) return 'unreadable';
    const graph = RichGraph.safeParse(parsed.graph);
    if (!graph.success) return 'unreadable';
    return { version: known, savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : '', graph: graph.data };
  } catch {
    return 'unreadable';
  }
}

/** A key of the same base and diagram scope at a higher version exists: a newer build owns that data. */
export function hasNewerKey(port: StoragePort, baseKey: string, scopedKey: string): boolean {
  const base = /^(.*)\.v(\d+)$/.exec(baseKey);
  if (!base) return false;
  const suffix = scopedKey.slice(baseKey.length);
  return port.keys().some((key) => {
    const match = /^(.*)\.v(\d+)(@.*)?$/.exec(key);
    return !!match && match[1] === base[1] && Number(match[2]) > Number(base[2]) && (match[3] ?? '') === suffix;
  });
}

export type GraphRead = {
  graph: RichGraphType | null;
  savedAt: string | null;
  /** The diagram was written by a newer build: show nothing, write nothing. */
  newer: boolean;
};

/**
 * Reads v2, then v1 (a v1 record is a subset of the v2 shape, so it needs no rewrite: the next
 * save writes v2). When both are readable the later `savedAt` wins; a tie goes to v2. `scope` maps a
 * base key to the key of one diagram.
 */
export function readGraph(port: StoragePort, scope: (base: string) => string): GraphRead {
  const key2 = scope(GRAPH_KEY_V2);
  const empty: GraphRead = { graph: null, savedAt: null, newer: false };
  if (hasNewerKey(port, GRAPH_KEY_V2, key2)) return { ...empty, newer: true };
  const v2 = parseGraphRecord(port.get(key2), 2);
  const v1 = parseGraphRecord(port.get(scope(GRAPH_KEY_V1)), 1);
  if (v2 === 'newer' || v1 === 'newer') return { ...empty, newer: true };
  const found = [v2, v1].filter((item): item is GraphRecord => typeof item === 'object');
  if (found.length === 0) return empty;
  const best = found.length === 2 && found[1].savedAt > found[0].savedAt ? found[1] : found[0];
  return { graph: best.graph, savedAt: best.savedAt, newer: false };
}

/**
 * Writes v2 always. A graph without v2 slots is mirrored to v1 (same `savedAt`) so a rollback to
 * v0.3.x still finds the current diagram; a graph with slots leaves v1 as it was, because a v1
 * build would strip the slots. Throws on a failed v2 write; the v1 mirror is best effort.
 */
export function writeGraph(port: StoragePort, scope: (base: string) => string, graph: RichGraphType, savedAt: string): void {
  port.set(scope(GRAPH_KEY_V2), JSON.stringify({ version: SCHEMA_VERSION, savedAt, graph }));
  if (graphUsesV2Slots(graph)) return;
  try {
    port.set(scope(GRAPH_KEY_V1), JSON.stringify({ version: 1, savedAt, graph }));
  } catch {
    // The v2 copy is saved; a stale v1 only costs rollback freshness.
  }
}
