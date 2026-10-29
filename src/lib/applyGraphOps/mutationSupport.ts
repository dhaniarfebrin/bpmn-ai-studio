import { CELL_SIZE } from '../coordSystem';
import { alignmentOffset, relativeCenter, type Box, type Point } from '../incrementalPlacement';
import type { MutationContext } from './context';
import {
  addRootElement,
  centerOf,
  copyableNames,
  isConnection,
  type ConnectionElement,
  type ElementRegistryLike,
  type ModdleEl,
  type ModdleRecord,
  type ShapeLike,
} from './modeler';

export const targetBo = (ctx: MutationContext, id: string): ModdleEl =>
  ctx.targetDiagram.byId.get(id) as ModdleEl;

// Copies the given properties from a target object into fresh moddle values that
// can be applied to a live object with updateModdleProperties.
export function copiedProperties(
  ctx: MutationContext,
  source: ModdleEl,
  live: ModdleEl,
  names: string[]
): ModdleRecord {
  const { bpmnFactory, moddleCopy } = ctx;
  const known = new Set(live.$descriptor.properties.map((property) => property.name));
  const wanted = names.filter((name) => known.has(name));
  const scratch = bpmnFactory.create(live.$type);
  moddleCopy.copyElement(source, scratch, wanted);
  const values: ModdleRecord = {};
  for (const name of wanted) {
    const value = scratch.get(name);
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item && typeof item === 'object' && '$type' in item) (item as ModdleEl).$parent = live;
    }
    values[name] = value;
  }
  return values;
}

// Copies a referenced root element (DataStore, Category) once, keeping its id.
export function copyRoot(ctx: MutationContext, source: ModdleEl): ModdleEl | null {
  const { definitions, bpmnFactory, moddleCopy } = ctx;
  if (!definitions) return null;
  const roots = (definitions.rootElements as ModdleEl[] | undefined) ?? [];
  const existing = roots.find((root) => root.id === source.id);
  if (existing) return existing;
  const copy = bpmnFactory.create(source.$type, { id: source.id });
  moddleCopy.copyElement(source, copy, copyableNames(source));
  // moddleCopy never copies categoryValue, so the values are copied here.
  const values = (source.categoryValue as ModdleEl[] | undefined) ?? [];
  if (values.length > 0) {
    copy.categoryValue = values.map((value) => {
      const valueCopy = bpmnFactory.create(value.$type, { id: value.id });
      moddleCopy.copyElement(value, valueCopy, copyableNames(value));
      valueCopy.$parent = copy;
      return valueCopy;
    });
  }
  addRootElement(definitions, copy);
  return copy;
}

// Source gateway `default` follows the target: set it on the flow, clear it off it.
export function syncDefault(ctx: MutationContext, flowId: string): void {
  const { registry, modeling, targetDiagram } = ctx;
  const flow = registry.get(flowId) as ConnectionElement | undefined;
  const source = flow?.source;
  if (!flow || !source?.businessObject) return;
  const wanted = targetDiagram.byId.get(source.id)?.['default'] as ModdleEl | undefined;
  const current = source.businessObject['default'];
  if (wanted?.id === flowId) {
    if (current !== flow.businessObject) modeling.updateProperties(source, { default: flow });
  } else if (current && current === flow.businessObject) {
    modeling.updateProperties(source, { default: undefined });
  }
}

// New shapes keep the target layout's offset from a neighbour, applied to the
// neighbour's live position. Without a neighbour the median live-vs-target
// offset of all shared shapes is used.
export function placementCenter(
  ctx: MutationContext,
  id: string,
  node: { attachedTo?: string; subprocessId?: string; center: Point }
): Point {
  const { registry, next, prevById, targetDiagram } = ctx;
  const own = targetDiagram.bounds.get(id);
  // The layout drops some shapes (a Group with no members), so the target has no
  // bounds for them; the renderer's grid position is the only source left.
  if (!own) return { x: node.center.x * CELL_SIZE, y: node.center.y * CELL_SIZE };
  const ownCenter = centerOf(own);
  // A boundary event must stay on its host's edge, so its host comes first even
  // when a flow neighbour has been moved by hand.
  const anchorIds = [
    ...(node.attachedTo === undefined ? [] : [node.attachedTo]),
    ...next.flows.filter((flow) => flow.to === id).map((flow) => flow.from),
    ...next.flows.filter((flow) => flow.from === id).map((flow) => flow.to),
    ...(node.subprocessId === undefined ? [] : [node.subprocessId]),
  ];
  for (const anchorId of anchorIds) {
    const live = registry.get(anchorId);
    const anchorTarget = targetDiagram.bounds.get(anchorId);
    if (live && !isConnection(live) && anchorTarget) {
      return relativeCenter(centerOf(live as ShapeLike), centerOf(anchorTarget), ownCenter);
    }
  }
  const pairs: Array<{ live: Point; target: Point }> = [];
  for (const element of next.elements) {
    if (!prevById.has(element.id)) continue;
    const live = registry.get(element.id);
    const box = targetDiagram.bounds.get(element.id);
    if (live && !isConnection(live) && box) {
      pairs.push({ live: centerOf(live as ShapeLike), target: centerOf(box) });
    }
  }
  const offset = alignmentOffset(pairs);
  return { x: ownCenter.x + offset.x, y: ownCenter.y + offset.y };
}

// Boxes a new shape inside `parent` must not land on. `ignored` ids are no obstacles: shapes the same
// edit removes (their slot is free for the shape that replaces them), or the shape being placed.
export function obstacleBoxes(
  registry: ElementRegistryLike,
  parent: unknown,
  ignored: ReadonlySet<string>
): Box[] {
  const ancestors = new Set<unknown>();
  for (let cursor = parent as ShapeLike | undefined; cursor; cursor = cursor.parent) {
    ancestors.add(cursor);
  }
  return registry
    .getAll()
    .filter(
      (element): element is ShapeLike =>
        !isConnection(element) &&
        typeof (element as ShapeLike).width === 'number' &&
        !(element as ShapeLike).labelTarget &&
        !ancestors.has(element) &&
        !ignored.has((element as ShapeLike).id) &&
        // Groups and annotations legitimately overlap flow nodes.
        !['bpmn:Group', 'bpmn:TextAnnotation'].includes(
          (element as ShapeLike).businessObject?.$type ?? ''
        )
    )
    .map((shape) => ({ x: shape.x, y: shape.y, width: shape.width, height: shape.height }));
}
