import { resolveContainerIds } from '@/lib/containerIds';
import type { GraphOp } from '@/lib/graphDiff';
import type { RichGraph } from '@/lib/richGraphSchema';

// The one CSS class for "the assistant just changed this" (see index.css).
export const CHANGED_MARKER = 'ai-changed';

// Removing a stale highlight is at most a few seconds late, never wrong.
const HIGHLIGHT_MS = 6000;

// Any of these means the canvas moved on: a user command, or the diagram was
// cleared (import, restore) or destroyed. The next apply re-marks if needed.
const END_EVENTS = ['commandStack.changed', 'diagram.clear', 'diagram.destroy'];

type CanvasLike = {
  addMarker: (id: string, marker: string) => void;
  removeMarker: (id: string, marker: string) => void;
};
type RegistryLike = { get: (id: string) => unknown };
type BusLike = {
  on: (event: string, handler: () => void) => void;
  off: (event: string, handler: () => void) => void;
};

const noop = () => {};

// Marks the shapes and connections with `ids` for `ms`, or until the next
// command on the canvas. Returns an idempotent cleanup. Never throws: a
// highlight is a courtesy and must not break an apply.
export function highlightChanges(
  modeler: unknown,
  ids: string[],
  ms: number = HIGHLIGHT_MS,
): () => void {
  try {
    const services = modeler as { get: (name: string) => unknown };
    const canvas = services.get('canvas') as CanvasLike;
    const registry = services.get('elementRegistry') as RegistryLike;
    const bus = services.get('eventBus') as BusLike;

    const marked: string[] = [];
    for (const id of new Set(ids)) {
      if (!registry.get(id)) continue;
      try {
        canvas.addMarker(id, CHANGED_MARKER);
        marked.push(id);
      } catch {
        // One shape that cannot be marked must not hide the others.
      }
    }
    if (marked.length === 0) return noop;

    let done = false;
    const cleanup = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      for (const event of END_EVENTS) bus.off(event, cleanup);
      for (const id of marked) {
        try {
          // After a clear the shape is gone; there is nothing left to unmark.
          if (registry.get(id)) canvas.removeMarker(id, CHANGED_MARKER);
        } catch {
          // The canvas may already be destroyed.
        }
      }
    };
    const timer = setTimeout(cleanup, ms);
    for (const event of END_EVENTS) bus.on(event, cleanup);
    return cleanup;
  } catch {
    return noop;
  }
}

// A participant on the canvas has its pool's id (graphToXml), unless the renderer had to give it
// another one (see resolveContainerIds). Lane ids are kept as they are.
function participantId(graph: RichGraph, poolId: string | undefined): string[] {
  const index = (graph.pools ?? []).findIndex((pool) => pool.id === poolId);
  return index < 0 ? [] : [resolveContainerIds(graph).participants[index]];
}

// Canvas ids of what an edit created or updated, for highlighting. Removed
// items are not on the canvas, except that a removed lane names its pool so a
// container-only edit still shows where it happened.
export function changedShapeIds(prev: RichGraph, next: RichGraph, ops: GraphOp[]): string[] {
  const ids: string[] = [];
  for (const op of ops) {
    if (op.kind === 'create-element') ids.push(op.element.id);
    else if (op.kind === 'create-flow') ids.push(op.flow.id);
    else if (op.kind === 'update-element' || op.kind === 'update-flow') ids.push(op.id);
  }

  const prevPools = new Map((prev.pools ?? []).map((pool) => [pool.id, pool] as const));
  for (const pool of next.pools ?? []) {
    if (prevPools.get(pool.id)?.name !== pool.name) ids.push(...participantId(next, pool.id));
  }

  // A lanes-only graph renders the process name as its one implicit pool.
  if (!next.pools?.length && next.lanes?.length && prev.process.name !== next.process.name) {
    ids.push('Participant_1');
  }

  const firstPool = (graph: RichGraph) => graph.pools?.[0]?.id;
  const prevLanes = new Map((prev.lanes ?? []).map((lane) => [lane.id, lane] as const));
  const nextLanes = new Map((next.lanes ?? []).map((lane) => [lane.id, lane] as const));
  for (const lane of nextLanes.values()) {
    const before = prevLanes.get(lane.id);
    const same =
      before !== undefined &&
      before.name === lane.name &&
      before.order === lane.order &&
      before.poolId === lane.poolId &&
      before.parentLaneId === lane.parentLaneId;
    if (same) continue;
    ids.push(lane.id);
  }
  for (const lane of prevLanes.values()) {
    if (!nextLanes.has(lane.id)) ids.push(...participantId(next, lane.poolId ?? firstPool(prev)));
  }
  return [...new Set(ids)];
}
