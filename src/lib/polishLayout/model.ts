import { BpmnModdle, type ModdleElement } from 'bpmn-moddle';
import { labelSize } from './labelText';
import { midX, type Box, type Pt } from './geometry';

export type El = ModdleElement;
export type Moddle = BpmnModdle & {
  create(type: string, attrs: object): El;
  toXML(element: El, options: { format: boolean }): Promise<{ xml: string }>;
};

export interface Shape {
  id: string;
  el: El;
  pe: El;
  box: Box;
  container: boolean;
  expanded: boolean;
}

export interface Edge {
  id: string;
  el: El;
  pe: El;
  name: string;
  pts: Pt[];
  source?: Shape;
  target?: Shape;
}

// One diagram plane: its shapes and edges, the room every placed label takes (keyed by the id of
// the element it names), the room the library gave labels that are not placed yet, and what
// changed, to be written back at the end.
export interface Plane {
  shapes: Shape[];
  edges: Edge[];
  labels: Map<string, Box>;
  pending: Map<string, Box>;
  movedEdges: Set<Edge>;
  movedLabels: Map<El, Box>;
}

const CONTAINERS = ['bpmn:Participant', 'bpmn:Lane', 'bpmn:Group'];
const SUBPROCESSES = ['bpmn:SubProcess', 'bpmn:Transaction', 'bpmn:AdHocSubProcess'];

export const list = (el: El | undefined, key: string): El[] => {
  const value = el?.[key];
  return Array.isArray(value) ? (value as El[]) : [];
};
const refId = (value: unknown): string | undefined => (value as El | undefined)?.id;
const toPt = (p: El): Pt => ({ x: p.x as number, y: p.y as number });

// Events, gateways and data objects carry their name in a label beside the shape.
export function hasExternalLabel(type: string): boolean {
  return type.endsWith('Event') || type.endsWith('Gateway') || type === 'bpmn:DataObjectReference' || type === 'bpmn:DataStoreReference';
}

// A shape whose name is drawn in a label beside it.
export const labelledShape = (shape: Shape) =>
  !shape.container && hasExternalLabel(shape.el.$type) && (shape.el.name ?? '').trim() !== '';

// bpmn-js keeps the middle of a label box and its top edge, then sizes it from the text, which it
// wraps at the box's width (at least 90 px).
export function drawnLabel(bounds: Box, text: string): Box {
  const size = labelSize(text, bounds.width);
  return { x: Math.round(midX(bounds) - size.width / 2), y: bounds.y, ...size };
}

function readPlane(plane: El): Plane {
  const shapes = new Map<string, Shape>();
  const edgeElements: El[] = [];
  for (const pe of list(plane, 'planeElement')) {
    const el = pe.bpmnElement as El | undefined;
    if (!el?.id) continue;
    if (pe.$type === 'bpmndi:BPMNShape' && pe.bounds) {
      const box = pe.bounds as Box;
      shapes.set(el.id, {
        id: el.id,
        el,
        pe,
        box,
        container: CONTAINERS.includes(el.$type),
        expanded: SUBPROCESSES.includes(el.$type) && pe.isExpanded !== false,
      });
    } else if (pe.$type === 'bpmndi:BPMNEdge' && list(pe, 'waypoint').length >= 2) edgeElements.push(pe);
  }
  const edges = edgeElements.map((pe): Edge => {
    const el = pe.bpmnElement as El;
    const source = shapes.get(refId(el.sourceRef) ?? '');
    const target = shapes.get(refId(el.targetRef) ?? '');
    return { id: el.id as string, el, pe, name: (el.name ?? '').trim() === '' ? '' : (el.name as string), pts: list(pe, 'waypoint').map(toPt), source, target };
  });
  const labels = new Map<string, Box>();
  for (const edge of edges) {
    const bounds = (edge.pe.label as El | undefined)?.bounds as Box | undefined;
    if (bounds && edge.name) labels.set(edge.id, drawnLabel(bounds, edge.name));
  }
  const pending = new Map<string, Box>();
  for (const shape of shapes.values()) {
    const bounds = (shape.pe.label as El | undefined)?.bounds as Box | undefined;
    if (bounds && labelledShape(shape)) pending.set(shape.id, drawnLabel(bounds, shape.el.name as string));
  }
  return { shapes: [...shapes.values()], edges, labels, pending, movedEdges: new Set(), movedLabels: new Map() };
}

export const readPlanes = (defs: El): Plane[] =>
  list(defs, 'diagrams')
    .map((diagram) => diagram.plane as El | undefined)
    .filter((plane): plane is El => !!plane)
    .map(readPlane);

// Records where a label now sits; only a label that really moves is written back.
export function placeLabel(plane: Plane, id: string, pe: El, rect: Box): void {
  const next = { ...rect, x: Math.round(rect.x), y: Math.round(rect.y) };
  plane.labels.set(id, next);
  const now = (pe.label as El | undefined)?.bounds as Box | undefined;
  if (now && now.x === next.x && now.y === next.y && now.width === next.width && now.height === next.height) {
    plane.movedLabels.delete(pe);
    return;
  }
  plane.movedLabels.set(pe, next);
}

export function writeBack(planes: Plane[], moddle: Moddle): boolean {
  let changed = false;
  for (const plane of planes) {
    for (const edge of plane.movedEdges) {
      edge.pe.waypoint = edge.pts.map((p) => moddle.create('dc:Point', { x: p.x, y: p.y }));
      changed = true;
    }
    for (const [pe, rect] of plane.movedLabels) {
      const label = pe.label as El | undefined;
      if (label?.bounds) Object.assign(label.bounds, rect);
      else pe.label = moddle.create('bpmndi:BPMNLabel', { bounds: moddle.create('dc:Bounds', rect) });
      changed = true;
    }
  }
  return changed;
}
