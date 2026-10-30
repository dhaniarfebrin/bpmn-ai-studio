import { reservedIds } from './containerIds';
import { placeProcessExt } from './extMerge';
import type { RichGraph, RichGraphPool } from './richGraphSchema';

// A black-box pool only stands next to a process pool. When every pool is a black box but the
// graph has a process to draw, the process gets a pool of its own, named after it (as the parser
// does for lanes without pools). Otherwise the process would render under the name "Client".
// Mutates `graph`; returns the repair message, or undefined when nothing changed.
export function addPoolForBlackBoxes(graph: RichGraph): string | undefined {
  const pools = graph.pools ?? [];
  if (pools.length === 0 || !pools.every((pool) => pool.blackBox)) return undefined;
  if (graph.elements.length === 0 && (graph.lanes ?? []).length === 0) return undefined;
  const taken = new Set([
    graph.process.id,
    ...graph.elements.map((element) => element.id),
    ...graph.flows.map((flow) => flow.id),
    ...(graph.lanes ?? []).map((lane) => lane.id),
    ...pools.map((pool) => pool.id),
    ...reservedIds(graph),
  ]);
  const base = `Pool_${graph.process.id}`;
  let id = base;
  for (let n = 2; taken.has(id); n += 1) id = `${base}_${n}`;
  graph.pools = [{ id, name: graph.process.name }, ...pools];
  return `pool ${id}: added for process ${graph.process.id}`;
}

// The same rule for the graph the app stores. Normalize only repairs what is rendered and
// compared, so without this the stored graph keeps black boxes alone, and the first manual edit
// on the canvas finds a pool (and lanes in it) the stored graph lacks: a container change.
// Lanes without a pool, or naming one that does not exist, join the new one, as normalize would
// put them. Returns `graph` itself when nothing is added.
export function withProcessPool(graph: RichGraph): RichGraph {
  const next = structuredClone(graph);
  if (!addPoolForBlackBoxes(next)) return graph;
  const pools = next.pools ?? [];
  const known = new Set(pools.map((pool) => pool.id));
  for (const lane of next.lanes ?? []) {
    if (lane.poolId === undefined || !known.has(lane.poolId)) lane.poolId = pools[0].id;
  }
  // The process now has a pool, so its engine data moves there from the process.
  return placeProcessExt(next);
}

// Why `pool` cannot become a black box, or undefined when it can. A black box owns no lane or
// step, and steps never move silently: the only process pool would otherwise lose its steps to a
// pool normalize adds for them.
export function blackBoxBlocker(graph: RichGraph, pool: RichGraphPool): string | undefined {
  const lanes = graph.lanes ?? [];
  if (lanes.some((lane) => lane.poolId === pool.id)) {
    return `pool ${pool.id} cannot become a black box: it has lanes. Remove or move them first.`;
  }
  const otherProcessPool = (graph.pools ?? []).some((other) => other.id !== pool.id && !other.blackBox);
  if (!otherProcessPool && (graph.elements.length > 0 || lanes.length > 0)) {
    return `pool ${pool.id} cannot become a black box: it holds the process steps. Remove them first, or add a black-box pool next to it instead.`;
  }
  return undefined;
}
