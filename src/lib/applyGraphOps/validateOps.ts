import type { GraphOp } from '../graphDiff';
import { isConnection, resolveEndpoint } from './modeler';
import { PATCH_MODDLE_PROPERTIES, type ApplyContext } from './context';

// An endpoint may be a shape on the canvas, a pool, or an element this op list creates.
function endpointMissing(ctx: ApplyContext, id: string): boolean {
  if (ctx.removedIds.has(id)) return true;
  const endpoint = resolveEndpoint(ctx.registry, ctx.prev.pools, id) ?? (ctx.createdIds.has(id) ? {} : undefined);
  return !endpoint || isConnection(endpoint);
}

// Only these flows can be reconnected in place; others stay on the full import.
const RECONNECTABLE = ['bpmn:SequenceFlow', 'bpmn:MessageFlow'];

// Reason an op cannot be applied incrementally, or null when it can. The reason is
// diagnostic-only: callers still fall back to a full import. A passing create-element
// records its id in ctx.createdIds so later create-flow ops may use it as an endpoint.
export function rejectionReason(op: GraphOp, ctx: ApplyContext): string | null {
  const { registry, prevById, nodeById, createdIds, removedIds, definitions, targetDiagram } = ctx;
  switch (op.kind) {
    case 'update-element': {
      const existing = registry.get(op.id);
      if (!existing || isConnection(existing) || !prevById.has(op.id)) {
        return `update-element ${op.id}: shape missing`;
      }
      if (!targetDiagram.byId.has(op.id)) return `update-element ${op.id}: not in target`;
      if (
        Object.keys(op.patch).some(
          (key) =>
            key !== 'name' && key !== 'label' && key !== 'type' && !(key in PATCH_MODDLE_PROPERTIES)
        )
      ) {
        return `update-element ${op.id}: unsupported patch`;
      }
      return null;
    }
    case 'update-flow': {
      const existing = registry.get(op.id);
      if (!existing || !isConnection(existing)) return `update-flow ${op.id}: missing edge`;
      if (!targetDiagram.byId.has(op.id)) return `update-flow ${op.id}: not in target`;
      if (
        Object.keys(op.patch).some(
          (key) =>
            key !== 'label' &&
            key !== 'description' &&
            key !== 'condition' &&
            key !== 'default' &&
            key !== 'from' &&
            key !== 'to'
        )
      ) {
        return `update-flow ${op.id}: unsupported patch`;
      }
      // An end that this edit removes and the patch does not replace: bpmn-js takes the connection
      // with it, so there is nothing to update. A replaced end is reconnected before the removal.
      const kept = [
        op.patch.from === undefined ? existing.source?.id : undefined,
        op.patch.to === undefined ? existing.target?.id : undefined,
      ];
      const gone = kept.find((id) => id !== undefined && removedIds.has(id));
      if (gone !== undefined) return `update-flow ${op.id}: connection removed with its endpoint ${gone}`;
      const ends = [op.patch.from, op.patch.to].filter((id): id is string => id !== undefined);
      if (ends.length > 0) {
        const type = existing.businessObject?.$type ?? '';
        if (!RECONNECTABLE.includes(type)) return `update-flow ${op.id}: cannot reconnect ${type}`;
        const missing = ends.find((id) => endpointMissing(ctx, id));
        if (missing !== undefined) return `update-flow ${op.id}: endpoint ${missing} missing`;
      }
      return null;
    }
    case 'remove-flow': {
      const existing = registry.get(op.id);
      if (!existing || !isConnection(existing)) return `remove-flow ${op.id}: missing edge`;
      return null;
    }
    case 'remove-element': {
      if (!registry.get(op.id) || !prevById.has(op.id)) {
        return `remove-element ${op.id}: missing shape`;
      }
      return null;
    }
    case 'create-element': {
      if (!nodeById.has(op.element.id)) return `create-element ${op.element.id}: no render node`;
      if (!targetDiagram.byId.has(op.element.id)) {
        return `create-element ${op.element.id}: not in target`;
      }
      // A copied reference would point into the target's moddle, not at the canvas's own root element.
      if (op.element.ref !== undefined) return `create-element ${op.element.id}: points to a root element`;
      // Hosted shapes are supported only when the host/subprocess shape exists.
      for (const hostId of [op.element.attachedTo, op.element.subprocessId]) {
        if (hostId === undefined) continue;
        const host = registry.get(hostId);
        if (!host || isConnection(host)) return `create-element ${op.element.id}: host missing`;
      }
      if (
        (op.element.type === 'bpmn:DataStoreReference' || op.element.type === 'bpmn:Group') &&
        !definitions
      ) {
        return `create-element ${op.element.id}: no definitions root`;
      }
      createdIds.add(op.element.id);
      return null;
    }
    case 'create-flow': {
      const kind = op.flow.kind ?? 'sequence';
      if (kind !== 'sequence' && kind !== 'association' && kind !== 'message') {
        return `create-flow ${op.flow.id}: unsupported kind ${kind}`;
      }
      if (!targetDiagram.byId.has(op.flow.id)) return `create-flow ${op.flow.id}: not in target`;
      if (op.flow.ref !== undefined) return `create-flow ${op.flow.id}: points to a root element`;
      for (const id of [op.flow.from, op.flow.to]) {
        if (endpointMissing(ctx, id)) return `create-flow ${op.flow.id}: endpoint ${id} missing`;
      }
      return null;
    }
    default:
      return `unsupported op ${(op as { kind?: string }).kind ?? '?'}`;
  }
}
