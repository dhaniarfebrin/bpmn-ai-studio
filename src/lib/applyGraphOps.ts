import type { GraphOp } from './graphDiff';
import type { RichGraph } from './richGraphSchema';
import { richGraphToRenderGraph } from './richGraphToRender';
import type { RenderGraph } from './graphToXml';
import { CELL_SIZE } from './coordSystem';
import { recordDiagnostic } from './diagnostics';

type ConnectionElement = {
  id: string;
  waypoints: unknown[];
  di?: { waypoint?: unknown };
};
type ShapeLike = { id: string; width?: number; height?: number };
type ElementRegistryLike = { get: (id: string) => unknown; getAll: () => unknown[] };
type ModelingLike = {
  updateProperties: (element: unknown, properties: Record<string, unknown>) => void;
  removeElements: (elements: unknown[]) => void;
  createShape: (shape: unknown, position: { x: number; y: number }, parent: unknown) => unknown;
  connect: (source: unknown, target: unknown, attrs: Record<string, unknown>) => unknown;
  layoutConnection: (connection: ConnectionElement) => void;
};
type ElementFactoryLike = { createShape: (attrs: Record<string, unknown>) => ShapeLike };
type BpmnFactoryLike = { create: (type: string, attrs?: Record<string, unknown>) => object };
type RenderNode = RenderGraph['nodes'][number];
type CanvasLike = { getRootElement: () => unknown };
type CommandStackLike = { clear: () => void };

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

const EVENT_DEFINITION_TYPE: Record<string, string> = {
  message: 'bpmn:MessageEventDefinition',
  timer: 'bpmn:TimerEventDefinition',
  signal: 'bpmn:SignalEventDefinition',
  error: 'bpmn:ErrorEventDefinition',
  escalation: 'bpmn:EscalationEventDefinition',
  conditional: 'bpmn:ConditionalEventDefinition',
  link: 'bpmn:LinkEventDefinition',
  terminate: 'bpmn:TerminateEventDefinition',
  compensate: 'bpmn:CompensateEventDefinition',
};

type ModdleElement = Record<string, unknown>;

// bpmn-js element objects are untyped; these guards read only the two optional fields used here.
function businessObjectOf(element: unknown): unknown {
  return element && typeof element === 'object' && 'businessObject' in element
    ? element.businessObject
    : undefined;
}

function diagramParentOf(element: unknown): unknown {
  return element && typeof element === 'object' && 'parent' in element ? element.parent : undefined;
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
    const businessObject = businessObjectOf(element) as ModdleElement | undefined;
    return (
      businessObject?.['$type'] === 'bpmn:Participant' &&
      businessObject['name'] === pool.name
    );
  });
}

// Definitions sit above the process or collaboration that canvas renders as root.
function rootDefinitions(modeler: ApplyModeler): ModdleElement | null {
  try {
    const canvas = service<{ getRootElement: () => unknown }>(modeler, 'canvas');
    const root = canvas.getRootElement() as { businessObject?: ModdleElement } | undefined;
    const parent = root?.businessObject?.['$parent'];
    return parent && typeof parent === 'object' ? (parent as ModdleElement) : null;
  } catch {
    return null;
  }
}

function addRootElement(definitions: ModdleElement, element: unknown): void {
  const roots = Array.isArray(definitions.rootElements)
    ? (definitions.rootElements as unknown[])
    : [];
  roots.push(element);
  definitions.rootElements = roots;
}

function formalExpression(bpmnFactory: BpmnFactoryLike, body: string): unknown {
  return bpmnFactory.create('bpmn:FormalExpression', { body });
}

// Event definitions that carry data cannot use elementFactory's eventDefinitionType.
function attachEventDefinition(
  bpmnFactory: BpmnFactoryLike,
  businessObject: ModdleElement,
  node: RenderNode,
): void {
  if (!node.eventDefinition) return;
  const type = EVENT_DEFINITION_TYPE[node.eventDefinition];
  if (!type) return;
  const definition = bpmnFactory.create(type, {
    id: `${node.eventDefinition}Def_${node.id}`,
  }) as ModdleElement;

  if (node.eventDefinition === 'timer' && node.timer) {
    const property =
      node.timer.type === 'duration'
        ? 'timeDuration'
        : node.timer.type === 'date'
          ? 'timeDate'
          : 'timeCycle';
    definition[property] = formalExpression(bpmnFactory, node.timer.value);
  } else if (node.eventDefinition === 'conditional') {
    definition.condition = formalExpression(bpmnFactory, node.condition ?? '');
  } else if (node.eventDefinition === 'link') {
    definition.name = node.linkName ?? node.name ?? '';
  }

  businessObject.eventDefinitions = [definition];
}

function attachLoop(
  bpmnFactory: BpmnFactoryLike,
  businessObject: ModdleElement,
  node: RenderNode,
): void {
  if (!node.loop) return;
  if (node.loop.type === 'standard') {
    const loop = bpmnFactory.create('bpmn:StandardLoopCharacteristics', {
      ...(node.loop.testBefore === undefined ? {} : { testBefore: node.loop.testBefore }),
      ...(node.loop.maximum === undefined ? {} : { loopMaximum: node.loop.maximum }),
    }) as ModdleElement;
    if (node.loop.condition) {
      loop.loopCondition = formalExpression(bpmnFactory, node.loop.condition);
    }
    businessObject.loopCharacteristics = loop;
    return;
  }
  const loop = bpmnFactory.create('bpmn:MultiInstanceLoopCharacteristics', {
    isSequential: node.loop.type === 'sequential',
  }) as ModdleElement;
  if (node.loop.cardinality) {
    loop.loopCardinality = formalExpression(bpmnFactory, node.loop.cardinality);
  }
  if (node.loop.completionCondition) {
    loop.completionCondition = formalExpression(bpmnFactory, node.loop.completionCondition);
  }
  businessObject.loopCharacteristics = loop;
}


// Waypoints are produced after import, so every connection is routed here again.
function layoutConnections(modeler: ApplyModeler): void {
  const connections = service<ElementRegistryLike>(modeler, 'elementRegistry')
    .getAll()
    .filter(isConnection)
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
 * Applies a diff incrementally. Returns true only when every op was applied; any
 * unsupported op or failure returns false so the caller re-imports the full diagram.
 */
export function applyGraphOps(
  modeler: ApplyModeler,
  prev: RichGraph,
  next: RichGraph,
  ops: GraphOp[],
): boolean {
  const registry = service<ElementRegistryLike>(modeler, 'elementRegistry');
  const render = richGraphToRenderGraph(next);
  const nodeById = new Map(render.nodes.map((node) => [node.id, node] as const));
  const prevById = new Map(prev.elements.map((element) => [element.id, element] as const));
  const nextById = new Map(next.elements.map((element) => [element.id, element] as const));
  const createdIds = new Set<string>();
  const definitions = rootDefinitions(modeler);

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
          if (Object.keys(op.patch).some((key) => key !== 'name' && key !== 'label')) {
            return `update-element ${op.id}: unsupported patch`;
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
          // Hosted shapes are supported only when the host/subprocess shape exists.
          for (const hostId of [op.element.attachedTo, op.element.subprocessId]) {
            if (hostId === undefined) continue;
            const host = registry.get(hostId);
            if (!host || isConnection(host)) return `create-element ${op.element.id}: host missing`;
          }
          if (op.element.text !== undefined && op.element.type !== 'bpmn:TextAnnotation') {
            return `create-element ${op.element.id}: text on a non-annotation`;
          }
          // Only the condition attribute reaches the incremental path; other
          // attribute fields are not applied here.
          if (
            op.element.attributes !== undefined &&
            Object.keys(op.element.attributes).some((key) => key !== 'condition')
          ) {
            return `create-element ${op.element.id}: unsupported attributes`;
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
          // update-flow and any future op kind.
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
  const canvas = service<CanvasLike>(modeler, 'canvas');

  try {
    for (const op of ops) {
      switch (op.kind) {
        case 'update-element': {
          const shape = registry.get(op.id);
          const element = nextById.get(op.id);
          modeling.updateProperties(shape, {
            name: element ? (element.label ?? element.name) : op.patch.name,
          });
          break;
        }
        case 'create-element': {
          const node = nodeById.get(op.element.id);
          if (!node) return false;
          // The graph id must survive, otherwise later diffs cannot resolve the shape.
          const host = node.attachedTo === undefined ? undefined : registry.get(node.attachedTo);
          const hostBusinessObject = businessObjectOf(host);

          let businessObject: ModdleElement;
          if (node.type === 'bpmn:DataStoreReference') {
            if (!definitions) return false;
            const dataStore = bpmnFactory.create('bpmn:DataStore', {
              id: `DataStore_${node.id}`,
              ...(node.name ? { name: node.name } : {}),
            });
            addRootElement(definitions, dataStore);
            businessObject = bpmnFactory.create('bpmn:DataStoreReference', {
              id: node.id,
              ...(node.name ? { name: node.name } : {}),
              dataStoreRef: dataStore,
            }) as ModdleElement;
          } else if (node.type === 'bpmn:Group') {
            if (!definitions) return false;
            const categoryValue = bpmnFactory.create('bpmn:CategoryValue', {
              id: `CategoryValue_${node.id}`,
              value: node.name || node.id,
            });
            const category = bpmnFactory.create('bpmn:Category', {
              id: `Category_${node.id}`,
              categoryValue: [categoryValue],
            });
            addRootElement(definitions, category);
            businessObject = bpmnFactory.create('bpmn:Group', {
              id: node.id,
              categoryValueRef: categoryValue,
            }) as ModdleElement;
          } else {
            businessObject = bpmnFactory.create(node.type, {
              id: node.id,
              ...(hostBusinessObject === undefined ? {} : { attachedToRef: hostBusinessObject }),
              ...(node.calledElement === undefined ? {} : { calledElement: node.calledElement }),
              ...(node.isForCompensation ? { isForCompensation: true } : {}),
              ...(node.triggeredByEvent ? { triggeredByEvent: true } : {}),
              ...(node.type === 'bpmn:BoundaryEvent'
                ? { cancelActivity: node.cancelActivity !== false }
                : {}),
              ...(node.transaction?.method ? { method: node.transaction.method } : {}),
              ...(node.transaction?.protocol ? { protocol: node.transaction.protocol } : {}),
            }) as ModdleElement;
            attachEventDefinition(bpmnFactory, businessObject, node);
            attachLoop(bpmnFactory, businessObject, node);
          }

          const attrs: Record<string, unknown> = { type: node.type, businessObject };
          const eventDefinitions = businessObject.eventDefinitions as unknown[] | undefined;
          if (node.eventDefinition && !eventDefinitions?.length) {
            attrs.eventDefinitionType = EVENT_DEFINITION_TYPE[node.eventDefinition];
          }
          const shape = elementFactory.createShape(attrs);
          const lane = node.laneId === undefined ? undefined : registry.get(node.laneId);
          const parent =
            node.attachedTo !== undefined
              ? diagramParentOf(host)
              : node.subprocessId === undefined
                ? undefined
                : registry.get(node.subprocessId);
          const created = modeling.createShape(
            shape,
            {
              x: node.center.x * CELL_SIZE - (shape.width ?? 100) / 2,
              y: node.center.y * CELL_SIZE - (shape.height ?? 80) / 2,
            },
            parent ?? lane ?? canvas.getRootElement(),
          );
          if (node.type === 'bpmn:TextAnnotation') {
            modeling.updateProperties(created, { text: node.text ?? node.name });
          } else if (node.name) {
            modeling.updateProperties(created, { name: node.name });
          }
          break;
        }
        case 'create-flow': {
          const source = resolveEndpoint(registry, prev.pools, op.flow.from);
          const target = resolveEndpoint(registry, prev.pools, op.flow.to);
          if (!source || !target) return false;
          const kind = op.flow.kind ?? 'sequence';
          const flowType =
            kind === 'association'
              ? 'bpmn:Association'
              : kind === 'message'
                ? 'bpmn:MessageFlow'
                : 'bpmn:SequenceFlow';
          const businessObject = bpmnFactory.create(flowType, {
            id: op.flow.id,
            ...(op.flow.label === undefined ? {} : { name: op.flow.label }),
          });
          modeling.connect(source, target, {
            type: flowType,
            businessObject,
            // Message flows belong to the collaboration, not to a pool.
            ...(kind === 'message' ? { parent: canvas.getRootElement() } : {}),
          });
          break;
        }
        case 'remove-flow': {
          modeling.removeElements([registry.get(op.id)]);
          break;
        }
        case 'remove-element': {
          // Connections of this element were removed by earlier ops; bpmn-js also
          // drops any that remain attached.
          modeling.removeElements([registry.get(op.id)]);
          break;
        }
        default:
          return false;
      }
    }

    layoutConnections(modeler);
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
