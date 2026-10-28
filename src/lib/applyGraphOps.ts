import { BpmnModdle } from 'bpmn-moddle';
import type { GraphOp } from './graphDiff';
import type { RichGraph } from './richGraphSchema';
import { richGraphToRenderGraph } from './richGraphToRender';
import { CELL_SIZE } from './coordSystem';
import { recordDiagnostic } from './diagnostics';
import {
  alignmentOffset,
  firstFreeCenter,
  relativeCenter,
  type Box,
  type Point,
} from './incrementalPlacement';

type ConnectionElement = {
  id: string;
  waypoints: unknown[];
  source?: ShapeLike;
  target?: ShapeLike;
  businessObject?: ModdleEl;
  di?: { waypoint?: unknown };
};
type ShapeLike = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  parent?: ShapeLike;
  labelTarget?: unknown;
  businessObject?: ModdleEl;
};
type ElementRegistryLike = { get: (id: string) => unknown; getAll: () => unknown[] };
type ModelingLike = {
  updateProperties: (element: unknown, properties: Record<string, unknown>) => void;
  updateModdleProperties: (
    element: unknown,
    moddleElement: unknown,
    properties: Record<string, unknown>,
  ) => void;
  removeElements: (elements: unknown[]) => void;
  createShape: (
    shape: unknown,
    position: Point,
    parent: unknown,
    hints?: Record<string, unknown>,
  ) => unknown;
  connect: (source: unknown, target: unknown, attrs: Record<string, unknown>) => unknown;
  layoutConnection: (connection: ConnectionElement) => void;
};
type ElementFactoryLike = { createShape: (attrs: Record<string, unknown>) => ShapeLike };
type BpmnFactoryLike = { create: (type: string, attrs?: Record<string, unknown>) => ModdleEl };
type ModdleCopyLike = {
  copyElement: (source: ModdleEl, target: ModdleEl, propertyNames?: string[]) => ModdleEl;
};
type BpmnReplaceLike = {
  replaceElement: (element: unknown, target: { type: string }) => ShapeLike;
};
type CanvasLike = { getRootElement: () => unknown };
type CommandStackLike = { clear: () => void };

// Moddle elements are untyped in bpmn-js; this is the slice used here.
type ModdleEl = {
  $type: string;
  $parent?: ModdleEl;
  $descriptor: { properties: Array<{ name: string; isReference?: boolean }> };
  id?: string;
  get: (name: string) => unknown;
  [key: string]: unknown;
};

// The bpmn-js Modeler is a service locator, so nothing here imports bpmn-js types.
export type ApplyModeler = { get: (name: string) => unknown };

function service<T>(modeler: ApplyModeler, name: string): T {
  return modeler.get(name) as T;
}

function isConnection(el: unknown): el is ConnectionElement {
  return (
    typeof el === 'object' &&
    el !== null &&
    'waypoints' in el &&
    Array.isArray(el.waypoints) &&
    'id' in el &&
    typeof el.id === 'string'
  );
}

type ModdleRecord = Record<string, unknown>;

// bpmn-js element objects are untyped; this guard reads only the one optional field used here.
function businessObjectOf(element: unknown): unknown {
  return element && typeof element === 'object' && 'businessObject' in element
    ? element.businessObject
    : undefined;
}

// The renderer names participant shapes Participant_N, so a RichGraph pool id
// must fall back to the participant with the matching name.
function resolveEndpoint(
  registry: ElementRegistryLike,
  pools: RichGraph['pools'],
  id: string,
): unknown {
  const direct = registry.get(id);
  if (direct) return direct;
  const pool = (pools ?? []).find((item) => item.id === id);
  if (!pool) return undefined;
  return registry.getAll().find((element) => {
    const businessObject = businessObjectOf(element) as ModdleRecord | undefined;
    return (
      businessObject?.['$type'] === 'bpmn:Participant' &&
      businessObject['name'] === pool.name
    );
  });
}

// Definitions sit above the process or collaboration that canvas renders as root.
function rootDefinitions(modeler: ApplyModeler): ModdleEl | null {
  try {
    const canvas = service<{ getRootElement: () => unknown }>(modeler, 'canvas');
    const root = canvas.getRootElement() as { businessObject?: ModdleRecord } | undefined;
    const parent = root?.businessObject?.['$parent'];
    return parent && typeof parent === 'object' ? (parent as ModdleEl) : null;
  } catch {
    return null;
  }
}

function addRootElement(definitions: ModdleEl, element: ModdleEl): void {
  const roots = Array.isArray(definitions.rootElements)
    ? (definitions.rootElements as ModdleEl[])
    : [];
  element.$parent = definitions;
  roots.push(element);
  definitions.rootElements = roots;
}

type TargetDiagram = {
  byId: Map<string, ModdleEl>;
  bounds: Map<string, Box & { isExpanded?: boolean }>;
};

// The target XML is parsed with its own moddle: moddleCopy refuses ids already
// claimed in the canvas moddle, so the source objects must live elsewhere.
async function parseTarget(xml: string): Promise<TargetDiagram | null> {
  const parsed = (await new BpmnModdle().fromXML(xml)) as {
    elementsById?: Record<string, ModdleEl>;
  };
  if (!parsed.elementsById) return null;
  const byId = new Map<string, ModdleEl>();
  const bounds: TargetDiagram['bounds'] = new Map();
  for (const element of Object.values(parsed.elementsById)) {
    if (element.$type === 'bpmndi:BPMNShape') {
      const ref = element.bpmnElement as ModdleEl | undefined;
      const box = element.bounds as Box | undefined;
      if (ref?.id && box) {
        const isExpanded = element.isExpanded as boolean | undefined;
        bounds.set(ref.id, {
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
          ...(isExpanded === undefined ? {} : { isExpanded }),
        });
      }
    } else if (!element.$type.startsWith('bpmndi:')) {
      byId.set(element.id as string, element);
    }
  }
  return { byId, bounds };
}

function centerOf(box: Box): Point {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

// Properties moddleCopy may copy. References are skipped by design; the three that
// matter (host, data store, category value) are re-wired after the copy.
function copyableNames(element: ModdleEl): string[] {
  return element.$descriptor.properties
    .filter((property) => !property.isReference)
    .map((property) => property.name);
}

// RichGraph element fields whose value lives in these moddle properties.
const PATCH_MODDLE_PROPERTIES: Record<string, string> = {
  eventDefinition: 'eventDefinitions',
  timer: 'eventDefinitions',
  attributes: 'eventDefinitions',
  loop: 'loopCharacteristics',
  calledElement: 'calledElement',
  isForCompensation: 'isForCompensation',
  cancelActivity: 'cancelActivity',
};

// Waypoints of touched connections are produced after the edit, so they are routed here again.
function layoutConnections(modeler: ApplyModeler, touchedIds: Set<string>): void {
  const connections = service<ElementRegistryLike>(modeler, 'elementRegistry')
    .getAll()
    .filter(isConnection)
    .filter(
      (connection) =>
        touchedIds.has(connection.source?.id ?? '') ||
        touchedIds.has(connection.target?.id ?? ''),
    )
    .sort((a, b) => a.id.localeCompare(b.id));

  const modeling = service<ModelingLike>(modeler, 'modeling');
  for (const connection of connections) {
    try {
      modeling.layoutConnection(connection);
    } catch {
      // A single unroutable connection must not abort the rest.
    }
  }
  service<CommandStackLike>(modeler, 'commandStack').clear();
}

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
  targetXml: string,
): Promise<boolean> {
  const registry = service<ElementRegistryLike>(modeler, 'elementRegistry');
  const render = richGraphToRenderGraph(next);
  const nodeById = new Map(render.nodes.map((node) => [node.id, node] as const));
  const prevById = new Map(prev.elements.map((element) => [element.id, element] as const));
  const createdIds = new Set<string>();
  const definitions = rootDefinitions(modeler);

  let target: TargetDiagram | null;
  try {
    target = await parseTarget(targetXml);
  } catch (err) {
    recordDiagnostic(
      'warn',
      'Incremental apply skipped',
      `target diagram unreadable: ${err instanceof Error ? err.message : String(err)}`,
    );
    return false;
  }
  if (!target) {
    recordDiagnostic('warn', 'Incremental apply skipped', 'target diagram has no id index');
    return false;
  }
  const targetDiagram = target;

  // Validate every op before the first mutation. The reason is diagnostic-only:
  // callers still fall back to a full import.
  const rejection = ((): string | null => {
    for (const op of ops) {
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
                key !== 'name' &&
                key !== 'label' &&
                key !== 'type' &&
                !(key in PATCH_MODDLE_PROPERTIES),
            )
          ) {
            return `update-element ${op.id}: unsupported patch`;
          }
          break;
        }
        case 'update-flow': {
          const existing = registry.get(op.id);
          if (!existing || !isConnection(existing)) return `update-flow ${op.id}: missing edge`;
          if (!targetDiagram.byId.has(op.id)) return `update-flow ${op.id}: not in target`;
          if (
            Object.keys(op.patch).some(
              (key) => key !== 'label' && key !== 'condition' && key !== 'default',
            )
          ) {
            return `update-flow ${op.id}: unsupported patch`;
          }
          break;
        }
        case 'remove-flow': {
          const existing = registry.get(op.id);
          if (!existing || !isConnection(existing)) return `remove-flow ${op.id}: missing edge`;
          break;
        }
        case 'remove-element': {
          if (!registry.get(op.id) || !prevById.has(op.id)) {
            return `remove-element ${op.id}: missing shape`;
          }
          break;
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
          break;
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
          break;
        }
        default:
          return `unsupported op ${(op as { kind?: string }).kind ?? '?'}`;
      }
    }
    return null;
  })();

  if (rejection) {
    recordDiagnostic('warn', 'Incremental apply skipped', rejection);
    return false;
  }

  const modeling = service<ModelingLike>(modeler, 'modeling');
  const elementFactory = service<ElementFactoryLike>(modeler, 'elementFactory');
  const bpmnFactory = service<BpmnFactoryLike>(modeler, 'bpmnFactory');
  const moddleCopy = service<ModdleCopyLike>(modeler, 'moddleCopy');
  const bpmnReplace = service<BpmnReplaceLike>(modeler, 'bpmnReplace');
  const canvas = service<CanvasLike>(modeler, 'canvas');

  const touchedIds = new Set<string>();
  const targetBo = (id: string): ModdleEl => targetDiagram.byId.get(id) as ModdleEl;

  // Copies the given properties from a target object into fresh moddle values that
  // can be applied to a live object with updateModdleProperties.
  function copiedProperties(source: ModdleEl, live: ModdleEl, names: string[]): ModdleRecord {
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
  function copyRoot(source: ModdleEl): ModdleEl | null {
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
  function syncDefault(flowId: string): void {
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
  function placementCenter(
    id: string,
    node: { attachedTo?: string; subprocessId?: string; center: Point },
  ): Point {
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

  function obstacleBoxes(parent: unknown): Box[] {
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
          // Groups and annotations legitimately overlap flow nodes.
          !['bpmn:Group', 'bpmn:TextAnnotation'].includes(
            (element as ShapeLike).businessObject?.$type ?? '',
          ),
      )
      .map((shape) => ({ x: shape.x, y: shape.y, width: shape.width, height: shape.height }));
  }

  try {
    for (const op of ops) {
      switch (op.kind) {
        case 'update-element': {
          let shape = registry.get(op.id) as ShapeLike;
          const source = targetBo(op.id);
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
                .filter((name): name is string => name !== undefined),
            ),
          ];
          const live = shape.businessObject as ModdleEl;
          if (names.length > 0) {
            modeling.updateModdleProperties(shape, live, copiedProperties(source, live, names));
          }
          break;
        }
        case 'update-flow': {
          const flow = registry.get(op.id) as ConnectionElement & { businessObject: ModdleEl };
          const source = targetBo(op.id);
          if ('label' in op.patch) modeling.updateProperties(flow, { name: source.name });
          if ('condition' in op.patch) {
            modeling.updateModdleProperties(
              flow,
              flow.businessObject,
              copiedProperties(source, flow.businessObject, ['conditionExpression']),
            );
          }
          if ('default' in op.patch) syncDefault(op.id);
          break;
        }
        case 'create-element': {
          const node = nodeById.get(op.element.id);
          if (!node) return false;
          const source = targetBo(op.element.id);
          const box = targetDiagram.bounds.get(op.element.id);
          const host = node.attachedTo === undefined ? undefined : registry.get(node.attachedTo);

          // The graph id must survive, otherwise later diffs cannot resolve the shape.
          const businessObject = bpmnFactory.create(source.$type, { id: op.element.id });
          moddleCopy.copyElement(source, businessObject, copyableNames(source));
          const hostBusinessObject = businessObjectOf(host);
          if (hostBusinessObject !== undefined) businessObject.attachedToRef = hostBusinessObject;
          const dataStore = source['dataStoreRef'] as ModdleEl | undefined;
          if (dataStore) businessObject.dataStoreRef = copyRoot(dataStore) ?? undefined;
          const categoryValue = source['categoryValueRef'] as ModdleEl | undefined;
          if (categoryValue?.$parent) {
            const category = copyRoot(categoryValue.$parent);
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
          let center = placementCenter(op.element.id, node);
          if (host === undefined) {
            center = firstFreeCenter(center, shape, obstacleBoxes(parent));
          }
          modeling.createShape(shape, center, parent, host === undefined ? undefined : { attach: true });
          touchedIds.add(op.element.id);
          break;
        }
        case 'create-flow': {
          const source = resolveEndpoint(registry, prev.pools, op.flow.from);
          const target = resolveEndpoint(registry, prev.pools, op.flow.to);
          if (!source || !target) return false;
          const original = targetBo(op.flow.id);
          const businessObject = bpmnFactory.create(original.$type, { id: op.flow.id });
          moddleCopy.copyElement(original, businessObject, copyableNames(original));
          modeling.connect(source, target, {
            type: original.$type,
            businessObject,
            // Message flows belong to the collaboration, not to a pool.
            ...(original.$type === 'bpmn:MessageFlow' ? { parent: canvas.getRootElement() } : {}),
          });
          syncDefault(op.flow.id);
          break;
        }
        case 'remove-flow': {
          modeling.removeElements([registry.get(op.id)]);
          break;
        }
        case 'remove-element': {
          // Neighbours keep their shapes but lose a connection, so their remaining
          // connections are routed again.
          for (const flow of prev.flows) {
            if (flow.from === op.id) touchedIds.add(flow.to);
            if (flow.to === op.id) touchedIds.add(flow.from);
          }
          // Connections of this element were removed by earlier ops; bpmn-js also
          // drops any that remain attached.
          modeling.removeElements([registry.get(op.id)]);
          break;
        }
        default:
          return false;
      }
    }

    layoutConnections(modeler, touchedIds);
    return true;
  } catch (err) {
    recordDiagnostic(
      'warn',
      'Incremental apply failed',
      err instanceof Error ? err.message : String(err),
    );
    return false;
  }
}
