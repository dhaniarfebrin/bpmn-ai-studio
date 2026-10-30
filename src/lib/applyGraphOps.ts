import type { GraphOp } from './graphDiff';
import type { RichGraph } from './richGraphSchema';
import { richGraphToRenderGraph } from './richGraphToRender';
import { recordDiagnostic } from './diagnostics';
import type { ApplyContext, MutationContext } from './applyGraphOps/context';
import {
  layoutConnections,
  rootDefinitions,
  service,
  suspendBehaviors,
  type ApplyModeler,
  type BpmnFactoryLike,
  type BpmnReplaceLike,
  type CanvasLike,
  type ElementFactoryLike,
  type ElementRegistryLike,
  type ModdleCopyLike,
  type ModelingLike,
} from './applyGraphOps/modeler';
import {
  createElement,
  createFlow,
  removeElement,
  removeFlow,
  updateElement,
  updateFlow,
} from './applyGraphOps/mutations';
import { reconnectBeforeRemoval } from './applyGraphOps/order';
import { graphTarget } from './graphTarget';
import { parseTarget, type TargetDiagram } from './applyGraphOps/target';
import { rejectionReason } from './applyGraphOps/validateOps';

export type { ApplyModeler };

/**
 * Applies a diff incrementally, copying semantics from the target diagram instead of
 * per-type builders. Returns true only when every op was applied; any unsupported op
 * or failure returns false so the caller re-imports the full diagram. An unsupported
 * op is detected before the first mutation.
 */
export async function applyGraphOps(
  modeler: ApplyModeler,
  prev: RichGraph,
  next: RichGraph,
  ops: GraphOp[],
  targetXml: string
): Promise<boolean> {
  const registry = service<ElementRegistryLike>(modeler, 'elementRegistry');
  const render = richGraphToRenderGraph(next);
  const nodeById = new Map(render.nodes.map((node) => [node.id, node] as const));
  const prevById = new Map(prev.elements.map((element) => [element.id, element] as const));
  const createdIds = new Set<string>();
  const removedIds = new Set<string>();
  const definitions = rootDefinitions(modeler);

  let target: TargetDiagram | null;
  try {
    target = await parseTarget(targetXml, graphTarget(next));
  } catch (err) {
    recordDiagnostic(
      'warn',
      'Incremental apply skipped',
      `target diagram unreadable: ${err instanceof Error ? err.message : String(err)}`
    );
    return false;
  }
  if (!target) {
    recordDiagnostic('warn', 'Incremental apply skipped', 'target diagram has no id index');
    return false;
  }

  const ctx: ApplyContext = {
    modeler,
    registry,
    prev,
    next,
    nodeById,
    prevById,
    createdIds,
    removedIds,
    definitions,
    targetDiagram: target,
  };

  // Removals are known up front, so validation does not depend on where a removal falls in the
  // list; a flow that leaves a removed element is reconnected before that element goes.
  const ordered = reconnectBeforeRemoval(ops, registry);
  for (const op of ordered) if (op.kind === 'remove-element') removedIds.add(op.id);

  // Validate every op before the first mutation. The reason is diagnostic-only:
  // callers still fall back to a full import.
  let rejection: string | null = null;
  for (const op of ordered) {
    rejection = rejectionReason(op, ctx);
    if (rejection) break;
  }

  if (rejection) {
    recordDiagnostic('warn', 'Incremental apply skipped', rejection);
    return false;
  }

  const mutation: MutationContext = {
    ...ctx,
    modeling: service<ModelingLike>(modeler, 'modeling'),
    elementFactory: service<ElementFactoryLike>(modeler, 'elementFactory'),
    bpmnFactory: service<BpmnFactoryLike>(modeler, 'bpmnFactory'),
    moddleCopy: service<ModdleCopyLike>(modeler, 'moddleCopy'),
    bpmnReplace: service<BpmnReplaceLike>(modeler, 'bpmnReplace'),
    canvas: service<CanvasLike>(modeler, 'canvas'),
    touchedIds: new Set<string>(),
  };

  const resumeBehaviors = suspendBehaviors(modeler);
  try {
    for (const op of ordered) {
      switch (op.kind) {
        case 'update-element':
          updateElement(mutation, op);
          break;
        case 'update-flow':
          updateFlow(mutation, op);
          break;
        case 'create-element':
          if (!createElement(mutation, op)) return false;
          break;
        case 'create-flow':
          if (!createFlow(mutation, op)) return false;
          break;
        case 'remove-flow':
          removeFlow(mutation, op);
          break;
        case 'remove-element':
          removeElement(mutation, op);
          break;
        default:
          return false;
      }
    }

    layoutConnections(modeler, mutation.touchedIds);
    return true;
  } catch (err) {
    recordDiagnostic(
      'warn',
      'Incremental apply failed',
      err instanceof Error ? err.message : String(err)
    );
    return false;
  } finally {
    resumeBehaviors();
  }
}
