import type { RichGraph } from './richGraphSchema';

// A black-box pool only stands next to a process pool. When every pool is a black box but the
// graph has a process to draw, the process gets a pool of its own, named after it (as the parser
// does for lanes without pools). Otherwise the process would render under the name "Client".
// Mutates `graph`; returns the repair message, or undefined when nothing changed.
export function addPoolForBlackBoxes(
  graph: RichGraph,
  nextFreeId: (base: string, used: Set<string>) => string,
): string | undefined {
  const pools = graph.pools ?? [];
  if (pools.length === 0 || !pools.every((pool) => pool.blackBox)) return undefined;
  if (graph.elements.length === 0 && (graph.lanes ?? []).length === 0) return undefined;
  const taken = new Set([
    graph.process.id,
    ...graph.elements.map((element) => element.id),
    ...graph.flows.map((flow) => flow.id),
    ...(graph.lanes ?? []).map((lane) => lane.id),
    ...pools.map((pool) => pool.id),
  ]);
  const base = `Pool_${graph.process.id}`;
  const id = taken.has(base) ? nextFreeId(base, taken) : base;
  graph.pools = [{ id, name: graph.process.name }, ...pools];
  return `pool ${id}: added for process ${graph.process.id}`;
}
