import { canonical } from './graphDiff';
import { parseRichGraph } from './richGraphParse';
import { dropOpaque, stripForEdit } from './richGraphStrip';
import type { RichGraph, RichGraphElement } from './richGraphSchema';

// What a full-graph edit is allowed to change, as declared by the model's own
// edit plan. `elements` may also name pool or lane ids.
export type EditScope = { elements: string[]; containers: boolean };

const FROZEN_FIELDS = [
  'name',
  'type',
  'laneId',
  'description',
  'attributes',
  'eventDefinition',
  'timer',
  'loop',
  'text',
  'ref',
  'script',
  'scriptFormat',
] as const;

// Drift is measured against what the model was shown, read back the way its
// reply is read: stripForEdit drops descriptions and custom attributes, and
// the parser makes a lanes-only diagram's implicit pool explicit. Neither is
// the model's doing. The edit prompt also lets it omit descriptions and
// attributes, so only a value it actually sent counts.
function drifted(seen: RichGraphElement, after: RichGraphElement): boolean {
  return FROZEN_FIELDS.some((field) => {
    if ((field === 'description' || field === 'attributes') && after[field] === undefined) return false;
    return canonical(seen[field]) !== canonical(after[field]);
  });
}

function restore(element: RichGraphElement, before: RichGraphElement): void {
  const target = element as Record<string, unknown>;
  const source = before as Record<string, unknown>;
  for (const field of FROZEN_FIELDS) {
    if (source[field] === undefined) delete target[field];
    else target[field] = structuredClone(source[field]);
  }
}

type Named = { id: string; name: string };

// Ids whose entry differs between the two lists, base order first.
function changedIds(before: Named[], after: Named[]): string[] {
  const afterById = new Map(after.map((item) => [item.id, item]));
  const beforeIds = new Set(before.map((item) => item.id));
  return [
    ...before.filter((item) => canonical(item) !== canonical(afterById.get(item.id))),
    ...after.filter((item) => !beforeIds.has(item.id)),
  ].map((item) => item.id);
}

/**
 * Reverts what a full-graph edit changed outside its declared scope, so one
 * requested change cannot drift the rest of the diagram. New and removed
 * elements and flows are left as the model returned them. Without a scope
 * nothing is frozen. Inputs are never mutated.
 */
export function freezeOutOfScope(
  base: RichGraph,
  result: RichGraph,
  scope: EditScope | undefined,
  locked: string[],
): { graph: RichGraph; frozen: string[] } {
  if (!scope) return { graph: result, frozen: [] };
  const graph = structuredClone(result);
  const inScope = new Set(scope.elements);
  const frozen: string[] = [];

  const seen = parseRichGraph(JSON.stringify(stripForEdit(base)));
  const seenElements = new Map(seen.elements.map((element) => [element.id, element]));
  const baseElements = new Map(base.elements.map((element) => [element.id, element]));
  for (const element of graph.elements) {
    const before = baseElements.get(element.id);
    if (!before || inScope.has(element.id)) continue;
    if (drifted(seenElements.get(element.id) ?? before, element)) frozen.push(element.id);
    restore(element, before);
  }

  if (!scope.containers) {
    // A lane the model added for an in-scope or new element stays.
    const baseLaneIds = new Set((base.lanes ?? []).map((lane) => lane.id));
    const needed = new Set(
      graph.elements
        .filter((element) => !baseElements.has(element.id) || inScope.has(element.id))
        .map((element) => element.laneId),
    );
    const keptLanes = (graph.lanes ?? []).filter(
      (lane) => !baseLaneIds.has(lane.id) && needed.has(lane.id),
    );
    // Pools are restored below: a base without pools leaves no pool to point at.
    if (!base.pools?.length) for (const lane of keptLanes) delete lane.poolId;
    const resultLanes = (graph.lanes ?? []).filter((lane) => !keptLanes.includes(lane));
    // `seen` is what the model was shown, without engine data; the result may already have it
    // merged back (ids, ext), which is not the model's doing.
    const returned = structuredClone({ pools: graph.pools ?? [], lanes: resultLanes, process: graph.process });
    dropOpaque(returned);
    frozen.push(
      ...changedIds(seen.pools ?? [], returned.pools),
      ...changedIds(seen.lanes ?? [], returned.lanes),
    );
    if (canonical(seen.process) !== canonical(returned.process)) frozen.push(base.process.id);

    if (!base.pools?.length) delete graph.pools;
    else graph.pools = structuredClone(base.pools);
    if (base.lanes === undefined && keptLanes.length === 0) delete graph.lanes;
    else graph.lanes = [...structuredClone(base.lanes ?? []), ...keptLanes];
    graph.process = structuredClone(base.process);
    return { graph, frozen };
  }

  // Containers may change, but names the user typed on the canvas stay.
  const lockedIds = new Set(locked);
  for (const [before, after] of [
    [base.pools ?? [], graph.pools ?? []],
    [base.lanes ?? [], graph.lanes ?? []],
  ] as const) {
    for (const item of after) {
      if (!lockedIds.has(item.id) || inScope.has(item.id)) continue;
      const original = before.find((candidate) => candidate.id === item.id);
      if (!original || original.name === item.name) continue;
      item.name = original.name;
      frozen.push(item.id);
    }
  }
  return { graph, frozen };
}
