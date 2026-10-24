import type { GraphOp } from './graphDiff';
import type { RichGraph } from './richGraphSchema';
import { richGraphToRenderGraph } from './richGraphToRender';
import { CELL_SIZE } from './coordSystem';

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
type BpmnFactoryLike = { create: (type: string, attrs?: Record<string, unknown>) => unknown };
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

  // Validate every op before the first mutation.
  for (const op of ops) {
    switch (op.kind) {
      case 'update-element': {
        const existing = registry.get(op.id);
        if (!existing || isConnection(existing) || !prevById.has(op.id)) return false;
        if (Object.keys(op.patch).some((key) => key !== 'name' && key !== 'label')) return false;
        break;
      }
      case 'remove-flow': {
        const existing = registry.get(op.id);
        if (!existing || !isConnection(existing)) return false;
        break;
      }
      case 'remove-element': {
        if (!registry.get(op.id) || !prevById.has(op.id)) return false;
        break;
      }
      case 'create-element': {
        if (!nodeById.has(op.element.id)) return false;
        // Hosted shapes are supported only when the host/subprocess shape exists.
        for (const hostId of [op.element.attachedTo, op.element.subprocessId]) {
          if (hostId === undefined) continue;
          const host = registry.get(hostId);
          if (!host || isConnection(host)) return false;
        }
        if (
          op.element.timer !== undefined ||
          op.element.loop !== undefined ||
          op.element.linkName !== undefined ||
          (op.element.text !== undefined && op.element.type !== 'bpmn:TextAnnotation') ||
          op.element.group !== undefined ||
          op.element.attributes !== undefined ||
          op.element.eventDefinition === 'conditional'
        ) {
          return false;
        }
        createdIds.add(op.element.id);
        break;
      }
      case 'create-flow': {
        const kind = op.flow.kind ?? 'sequence';
        if (kind !== 'sequence' && kind !== 'association') return false;
        for (const id of [op.flow.from, op.flow.to]) {
          const endpoint = registry.get(id) ?? (createdIds.has(id) ? {} : undefined);
          if (!endpoint || isConnection(endpoint)) return false;
        }
        break;
      }
      default:
        // update-flow and any future op kind.
        return false;
    }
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
          const hostBusinessObject =
            host && typeof host === 'object' && 'businessObject' in host
              ? (host as { businessObject: unknown }).businessObject
              : undefined;
          const businessObject = bpmnFactory.create(node.type, {
            id: node.id,
            ...(hostBusinessObject === undefined ? {} : { attachedToRef: hostBusinessObject }),
          });
          const attrs: Record<string, unknown> = { type: node.type, businessObject };
          if (node.eventDefinition) {
            attrs.eventDefinitionType = EVENT_DEFINITION_TYPE[node.eventDefinition];
          }
          const shape = elementFactory.createShape(attrs);
          const lane = node.laneId === undefined ? undefined : registry.get(node.laneId);
          const parent =
            node.attachedTo !== undefined
              ? (host as { parent?: unknown } | undefined)?.parent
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
          const source = registry.get(op.flow.from);
          const target = registry.get(op.flow.to);
          if (!source || !target) return false;
          const kind = op.flow.kind ?? 'sequence';
          const flowType = kind === 'association' ? 'bpmn:Association' : 'bpmn:SequenceFlow';
          const businessObject = bpmnFactory.create(flowType, {
            id: op.flow.id,
            ...(op.flow.label === undefined ? {} : { name: op.flow.label }),
          });
          modeling.connect(source, target, { type: flowType, businessObject });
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
  } catch {
    return false;
  }
}
