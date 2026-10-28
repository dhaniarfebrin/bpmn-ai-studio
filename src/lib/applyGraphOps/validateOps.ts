import type { GraphOp } from '../graphDiff';
import { isConnection, resolveEndpoint } from './modeler';
import { PATCH_MODDLE_PROPERTIES, type ApplyContext } from './context';

// Reason an op cannot be applied incrementally, or null when it can. The reason is
// diagnostic-only: callers still fall back to a full import. A passing create-element
// records its id in ctx.createdIds so later create-flow ops may use it as an endpoint.
export function rejectionReason(op: GraphOp, ctx: ApplyContext): string | null {
  const { registry, prev, prevById, nodeById, createdIds, definitions, targetDiagram } = ctx;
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
          (key) => key !== 'label' && key !== 'condition' && key !== 'default'
        )
      ) {
        return `update-flow ${op.id}: unsupported patch`;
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
      for (const id of [op.flow.from, op.flow.to]) {
        const endpoint =
          resolveEndpoint(registry, prev.pools, id) ?? (createdIds.has(id) ? {} : undefined);
        if (!endpoint || isConnection(endpoint)) {
          return `create-flow ${op.flow.id}: endpoint ${id} missing`;
        }
      }
      return null;
    }
    default:
      return `unsupported op ${(op as { kind?: string }).kind ?? '?'}`;
  }
}
