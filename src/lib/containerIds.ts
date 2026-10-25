import type { RichGraph } from './richGraphSchema';

// The renderer writes participant ids as Participant_N while RichGraph keeps
// its own pool ids. Re-importing a manually edited canvas therefore produces
// renamed pools; align them back by unique name so containers stay stable.
export function alignContainerIds(graph: RichGraph, reference: RichGraph): RichGraph {
  const graphPools = graph.pools ?? [];
  const referencePools = reference.pools ?? [];

  const nameCount = (pools: { name: string }[]) => {
    const counts = new Map<string, number>();
    for (const pool of pools) counts.set(pool.name, (counts.get(pool.name) ?? 0) + 1);
    return counts;
  };
  const graphNames = nameCount(graphPools);
  const referenceNames = nameCount(referencePools);

  const referenceIdByName = new Map<string, string>();
  for (const pool of referencePools) {
    if (referenceNames.get(pool.name) === 1) referenceIdByName.set(pool.name, pool.id);
  }

  const elementIds = new Set(graph.elements.map((element) => element.id));
  const usedIds = new Set(graphPools.map((pool) => pool.id));
  const rename = new Map<string, string>();

  for (const pool of graphPools) {
    const target = referenceIdByName.get(pool.name);
    if (target === undefined || target === pool.id) continue;
    // Only rename an unambiguous, unused id; a collision would break the model.
    if (
      graphNames.get(pool.name) !== 1 ||
      usedIds.has(target) ||
      elementIds.has(target) ||
      elementIds.has(pool.id)
    ) {
      continue;
    }
    rename.set(pool.id, target);
    usedIds.add(target);
  }

  if (rename.size === 0 && graph.process.id === reference.process.id) return graph;
  const remap = (id: string) => rename.get(id) ?? id;
  const process =
    graph.process.kind === reference.process.kind
      ? { ...graph.process, id: reference.process.id }
      : graph.process;

  return {
    ...graph,
    process,
    pools: graph.pools?.map((pool) => ({ ...pool, id: remap(pool.id) })),
    lanes: graph.lanes?.map((lane) => ({
      ...lane,
      poolId: lane.poolId === undefined ? undefined : remap(lane.poolId),
    })),
    flows: graph.flows.map((flow) => ({ ...flow, from: remap(flow.from), to: remap(flow.to) })),
  };
}
