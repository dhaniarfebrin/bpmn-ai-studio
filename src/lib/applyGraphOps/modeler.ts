import type { RichGraph } from '../richGraphSchema';
import type { Box, Point } from '../incrementalPlacement';

export type ConnectionElement = {
  id: string;
  waypoints: unknown[];
  source?: ShapeLike;
  target?: ShapeLike;
  businessObject?: ModdleEl;
  di?: { waypoint?: unknown };
};
export type ShapeLike = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  parent?: ShapeLike;
  labelTarget?: unknown;
  businessObject?: ModdleEl;
};
export type ElementRegistryLike = { get: (id: string) => unknown; getAll: () => unknown[] };
export type ModelingLike = {
  updateProperties: (element: unknown, properties: Record<string, unknown>) => void;
  updateModdleProperties: (
    element: unknown,
    moddleElement: unknown,
    properties: Record<string, unknown>
  ) => void;
  removeElements: (elements: unknown[]) => void;
  createShape: (
    shape: unknown,
    position: Point,
    parent: unknown,
    hints?: Record<string, unknown>
  ) => unknown;
  connect: (source: unknown, target: unknown, attrs: Record<string, unknown>) => unknown;
  // Lays the connection out again itself; no docking point is needed when both ends are given.
  reconnect: (connection: unknown, source: unknown, target: unknown) => void;
  layoutConnection: (connection: ConnectionElement) => void;
};
export type ElementFactoryLike = { createShape: (attrs: Record<string, unknown>) => ShapeLike };
export type BpmnFactoryLike = {
  create: (type: string, attrs?: Record<string, unknown>) => ModdleEl;
};
export type ModdleCopyLike = {
  copyElement: (source: ModdleEl, target: ModdleEl, propertyNames?: string[]) => ModdleEl;
};
export type BpmnReplaceLike = {
  replaceElement: (element: unknown, target: { type: string }) => ShapeLike;
};
export type CanvasLike = { getRootElement: () => unknown };
export type CommandStackLike = { clear: () => void };

// Moddle elements are untyped in bpmn-js; this is the slice used here.
export type ModdleEl = {
  $type: string;
  $parent?: ModdleEl;
  $descriptor: { properties: Array<{ name: string; isReference?: boolean }> };
  id?: string;
  get: (name: string) => unknown;
  [key: string]: unknown;
};

// The bpmn-js Modeler is a service locator, so nothing here imports bpmn-js types.
export type ApplyModeler = { get: (name: string) => unknown };

export function service<T>(modeler: ApplyModeler, name: string): T {
  return modeler.get(name) as T;
}

/**
 * Pauses the engine's modeling behaviors (registered on a Camunda 7 or 8 canvas, see
 * features/bpmn/engineModules) until the returned function runs. A behavior rewrites extension
 * elements while an element is created; the incremental apply copies that data from the target
 * diagram and must not have it changed underneath. A plain canvas has none: a no-op then.
 */
export function suspendBehaviors(modeler: ApplyModeler): () => void {
  let gate: { suspended: boolean } | undefined;
  try {
    gate = modeler.get('behaviorsGate') as { suspended: boolean } | undefined;
  } catch {
    gate = undefined;
  }
  if (!gate) return () => {};
  const before = gate.suspended;
  gate.suspended = true;
  return () => {
    gate.suspended = before;
  };
}

export function isConnection(el: unknown): el is ConnectionElement {
  return (
    typeof el === 'object' &&
    el !== null &&
    'waypoints' in el &&
    Array.isArray(el.waypoints) &&
    'id' in el &&
    typeof el.id === 'string'
  );
}

export type ModdleRecord = Record<string, unknown>;

// bpmn-js element objects are untyped; this guard reads only the one optional field used here.
export function businessObjectOf(element: unknown): unknown {
  return element && typeof element === 'object' && 'businessObject' in element
    ? element.businessObject
    : undefined;
}

// The renderer gives a participant its pool's id; a canvas drawn before that (ids Participant_N)
// is still found through the participant with the matching name.
export function resolveEndpoint(
  registry: ElementRegistryLike,
  pools: RichGraph['pools'],
  id: string
): unknown {
  const direct = registry.get(id);
  if (direct) return direct;
  const pool = (pools ?? []).find((item) => item.id === id);
  if (!pool) return undefined;
  return registry.getAll().find((element) => {
    const businessObject = businessObjectOf(element) as ModdleRecord | undefined;
    return businessObject?.['$type'] === 'bpmn:Participant' && businessObject['name'] === pool.name;
  });
}

// Definitions sit above the process or collaboration that canvas renders as root.
export function rootDefinitions(modeler: ApplyModeler): ModdleEl | null {
  try {
    const canvas = service<{ getRootElement: () => unknown }>(modeler, 'canvas');
    const root = canvas.getRootElement() as { businessObject?: ModdleRecord } | undefined;
    const parent = root?.businessObject?.['$parent'];
    return parent && typeof parent === 'object' ? (parent as ModdleEl) : null;
  } catch {
    return null;
  }
}

export function addRootElement(definitions: ModdleEl, element: ModdleEl): void {
  const roots = Array.isArray(definitions.rootElements)
    ? (definitions.rootElements as ModdleEl[])
    : [];
  element.$parent = definitions;
  roots.push(element);
  definitions.rootElements = roots;
}

export function centerOf(box: Box): Point {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

// Properties moddleCopy may copy. References are skipped by design; the three that
// matter (host, data store, category value) are re-wired after the copy.
export function copyableNames(element: ModdleEl): string[] {
  return element.$descriptor.properties
    .filter((property) => !property.isReference)
    .map((property) => property.name);
}

// Waypoints of touched connections are produced after the edit, so they are routed here again.
export function layoutConnections(modeler: ApplyModeler, touchedIds: Set<string>): void {
  const connections = service<ElementRegistryLike>(modeler, 'elementRegistry')
    .getAll()
    .filter(isConnection)
    .filter(
      (connection) =>
        touchedIds.has(connection.source?.id ?? '') || touchedIds.has(connection.target?.id ?? '')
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
