import type { GraphOp } from '../graphDiff';
import { isConnection, type ElementRegistryLike } from './modeler';

// bpmn-js removes the connections attached to a shape together with it. "Delete a step and
// connect around it" diffs to a remove-element plus an update-flow that moves a flow off that
// step, and diffGraphs lists the removal first, which would take the flow along. So a kept flow
// that leaves a removed element is reconnected before the removals, after the elements it
// reconnects to have been created. Every other op keeps its place.
export function reconnectBeforeRemoval(ops: GraphOp[], registry: ElementRegistryLike): GraphOp[] {
  const removed = new Set(ops.flatMap((op) => (op.kind === 'remove-element' ? [op.id] : [])));
  if (removed.size === 0) return ops;

  const hoisted: Array<Extract<GraphOp, { kind: 'update-flow' }>> = [];
  for (const op of ops) {
    const live = op.kind === 'update-flow' ? registry.get(op.id) : undefined;
    if (op.kind !== 'update-flow' || !isConnection(live)) continue;
    if (
      (op.patch.from !== undefined && removed.has(live.source?.id ?? '')) ||
      (op.patch.to !== undefined && removed.has(live.target?.id ?? ''))
    ) {
      hoisted.push(op);
    }
  }
  if (hoisted.length === 0) return ops;

  const wanted = new Set(hoisted.flatMap((op) => [op.patch.from, op.patch.to]));
  const created = ops.filter((op) => op.kind === 'create-element' && wanted.has(op.element.id));
  const moved = new Set<GraphOp>([...hoisted, ...created]);
  const rest = ops.filter((op) => !moved.has(op));
  const firstRemoval = rest.findIndex((op) => op.kind === 'remove-element');
  return [...rest.slice(0, firstRemoval), ...created, ...hoisted, ...rest.slice(firstRemoval)];
}
