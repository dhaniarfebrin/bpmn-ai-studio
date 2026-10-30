import type { GraphOp } from '../graphDiff';
import { firstFreeCenter } from '../incrementalPlacement';
import type { MutationContext } from './context';
import { PATCH_MODDLE_PROPERTIES } from './context';
import {
  businessObjectOf,
  copyableNames,
  resolveEndpoint,
  type ConnectionElement,
  type ModdleEl,
  type ShapeLike,
} from './modeler';
import {
  copiedProperties,
  copyRoot,
  obstacleBoxes,
  placementCenter,
  syncDefault,
  targetBo,
} from './mutationSupport';

// One function per op kind. Each runs inside the caller's try block, so a throw
// makes the whole apply fail. createElement and createFlow return false when an
// endpoint cannot be resolved, which also makes the whole apply fail.

export function updateElement(
  ctx: MutationContext,
  op: Extract<GraphOp, { kind: 'update-element' }>
): void {
  const { registry, touchedIds, bpmnReplace, modeling } = ctx;
  let shape = registry.get(op.id) as ShapeLike;
  const source = targetBo(ctx, op.id);
  touchedIds.add(op.id);
  if ('type' in op.patch) {
    // A replaced shape gets a fresh id; the graph id must survive.
    shape = bpmnReplace.replaceElement(shape, { type: source.$type });
    if (shape.id !== op.id) modeling.updateProperties(shape, { id: op.id });
  }
  if ('name' in op.patch || 'label' in op.patch) {
    modeling.updateProperties(shape, { name: source.name });
  }
  const names = [
    ...new Set(
      Object.keys(op.patch)
        .map((key) => PATCH_MODDLE_PROPERTIES[key])
        .filter((name): name is string => name !== undefined)
    ),
  ];
  const live = shape.businessObject as ModdleEl;
  if (names.length > 0) {
    modeling.updateModdleProperties(shape, live, copiedProperties(ctx, source, live, names));
  }
}

export function updateFlow(
  ctx: MutationContext,
  op: Extract<GraphOp, { kind: 'update-flow' }>
): void {
  const { registry, prev, modeling } = ctx;
  const source = targetBo(ctx, op.id);
  const reconnected = op.patch.from !== undefined || op.patch.to !== undefined;
  if (reconnected) {
    const live = registry.get(op.id) as ConnectionElement;
    const end = (id: string | undefined, current: unknown) =>
      id === undefined ? current : resolveEndpoint(registry, prev.pools, id);
    const newSource = end(op.patch.from, live.source);
    const newTarget = end(op.patch.to, live.target);
    if (!newSource || !newTarget) throw new Error(`update-flow ${op.id}: endpoint missing`);
    modeling.reconnect(live, newSource, newTarget);
  }
  // bpmn-js may replace the connection (and its id) when the new ends call for another kind.
  const flow = registry.get(op.id) as (ConnectionElement & { businessObject: ModdleEl }) | undefined;
  if (!flow) throw new Error(`update-flow ${op.id}: connection was replaced`);
  if ('label' in op.patch) modeling.updateProperties(flow, { name: source.name });
  if ('description' in op.patch) {
    modeling.updateModdleProperties(
      flow,
      flow.businessObject,
      copiedProperties(ctx, source, flow.businessObject, ['documentation'])
    );
  }
  // Reconnecting can drop a condition or the old source's default, so both are synced again.
  if ('condition' in op.patch || (reconnected && source.conditionExpression !== undefined)) {
    modeling.updateModdleProperties(
      flow,
      flow.businessObject,
      copiedProperties(ctx, source, flow.businessObject, ['conditionExpression'])
    );
  }
  if ('default' in op.patch || reconnected) syncDefault(ctx, op.id);
}

export function createElement(
  ctx: MutationContext,
  op: Extract<GraphOp, { kind: 'create-element' }>
): boolean {
  const {
    registry,
    nodeById,
    targetDiagram,
    bpmnFactory,
    moddleCopy,
    elementFactory,
    canvas,
    modeling,
    touchedIds,
  } = ctx;
  const node = nodeById.get(op.element.id);
  if (!node) return false;
  const source = targetBo(ctx, op.element.id);
  const box = targetDiagram.bounds.get(op.element.id);
  const host = node.attachedTo === undefined ? undefined : registry.get(node.attachedTo);

  // The graph id must survive, otherwise later diffs cannot resolve the shape.
  const businessObject = bpmnFactory.create(source.$type, { id: op.element.id });
  moddleCopy.copyElement(source, businessObject, copyableNames(source));
  const hostBusinessObject = businessObjectOf(host);
  if (hostBusinessObject !== undefined) businessObject.attachedToRef = hostBusinessObject;
  const dataStore = source['dataStoreRef'] as ModdleEl | undefined;
  if (dataStore) businessObject.dataStoreRef = copyRoot(ctx, dataStore) ?? undefined;
  const categoryValue = source['categoryValueRef'] as ModdleEl | undefined;
  if (categoryValue?.$parent) {
    const category = copyRoot(ctx, categoryValue.$parent);
    businessObject.categoryValueRef = (
      (category?.categoryValue as ModdleEl[] | undefined) ?? []
    ).find((value) => value.id === categoryValue.id);
  }

  const shape = elementFactory.createShape({
    type: source.$type,
    businessObject,
    ...(box ? { width: box.width, height: box.height } : {}),
    ...(box?.isExpanded === undefined ? {} : { isExpanded: box.isExpanded }),
  });
  const lane = node.laneId === undefined ? undefined : registry.get(node.laneId);
  const parent =
    host ??
    (node.subprocessId === undefined ? undefined : registry.get(node.subprocessId)) ??
    lane ??
    canvas.getRootElement();
  // Boundary events sit on their host's edge; a collision nudge would detach them.
  let center = placementCenter(ctx, op.element.id, node);
  if (host === undefined) {
    center = firstFreeCenter(center, shape, obstacleBoxes(registry, parent, ctx.removedIds));
  }
  modeling.createShape(shape, center, parent, host === undefined ? undefined : { attach: true });
  touchedIds.add(op.element.id);
  return true;
}

export function createFlow(
  ctx: MutationContext,
  op: Extract<GraphOp, { kind: 'create-flow' }>
): boolean {
  const { registry, prev, bpmnFactory, moddleCopy, modeling, canvas } = ctx;
  const source = resolveEndpoint(registry, prev.pools, op.flow.from);
  const target = resolveEndpoint(registry, prev.pools, op.flow.to);
  if (!source || !target) return false;
  const original = targetBo(ctx, op.flow.id);
  const businessObject = bpmnFactory.create(original.$type, { id: op.flow.id });
  moddleCopy.copyElement(original, businessObject, copyableNames(original));
  modeling.connect(source, target, {
    type: original.$type,
    businessObject,
    // Message flows belong to the collaboration, not to a pool.
    ...(original.$type === 'bpmn:MessageFlow' ? { parent: canvas.getRootElement() } : {}),
  });
  syncDefault(ctx, op.flow.id);
  return true;
}

export function removeFlow(
  ctx: MutationContext,
  op: Extract<GraphOp, { kind: 'remove-flow' }>
): void {
  const { registry, modeling } = ctx;
  modeling.removeElements([registry.get(op.id)]);
}

export function removeElement(
  ctx: MutationContext,
  op: Extract<GraphOp, { kind: 'remove-element' }>
): void {
  const { registry, prev, touchedIds, modeling } = ctx;
  // Neighbours keep their shapes but lose a connection, so their remaining
  // connections are routed again.
  for (const flow of prev.flows) {
    if (flow.from === op.id) touchedIds.add(flow.to);
    if (flow.to === op.id) touchedIds.add(flow.from);
  }
  // Connections of this element were removed by earlier ops; bpmn-js also
  // drops any that remain attached.
  modeling.removeElements([registry.get(op.id)]);
}
