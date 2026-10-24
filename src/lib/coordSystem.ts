export const CELL_SIZE = 100;

const BASE_W: Record<string, number> = {
  'bpmn:StartEvent': 36,
  'bpmn:EndEvent': 36,
  'bpmn:ExclusiveGateway': 50,
  'bpmn:InclusiveGateway': 50,
  'bpmn:ComplexGateway': 50,
  'bpmn:ParallelGateway': 50,
  'bpmn:EventBasedGateway': 50,
  'bpmn:IntermediateThrowEvent': 36,
  'bpmn:IntermediateCatchEvent': 36,
  'bpmn:DataObjectReference': 36,
  'bpmn:BoundaryEvent': 36,
  'bpmn:TextAnnotation': 140,
  'bpmn:DataStoreReference': 50,
  'bpmn:Group': 200,
};
const BASE_H: Record<string, number> = {
  'bpmn:StartEvent': 36,
  'bpmn:EndEvent': 36,
  'bpmn:ExclusiveGateway': 50,
  'bpmn:InclusiveGateway': 50,
  'bpmn:ComplexGateway': 50,
  'bpmn:ParallelGateway': 50,
  'bpmn:EventBasedGateway': 50,
  'bpmn:IntermediateThrowEvent': 36,
  'bpmn:IntermediateCatchEvent': 36,
  'bpmn:DataObjectReference': 50,
  'bpmn:BoundaryEvent': 36,
  'bpmn:TextAnnotation': 40,
  'bpmn:DataStoreReference': 50,
  'bpmn:Group': 100,
};
const DEFAULT_W = 100;
const DEFAULT_H = 80;

export function nodeDim(type: string, scale = 1.0): { w: number; h: number } {
  return {
    w: Math.round((BASE_W[type] ?? DEFAULT_W) * scale),
    h: Math.round((BASE_H[type] ?? DEFAULT_H) * scale),
  };
}

export function logicalToPixel(lx: number, ly: number) {
  return { x: lx * CELL_SIZE, y: ly * CELL_SIZE };
}

export type Bounds = { x: number; y: number; width: number; height: number };
export type Side = 'top' | 'right' | 'bottom' | 'left';

export function nodeBounds(
  type: string,
  center: { x: number; y: number },
  scale = 1.0,
): Bounds {
  const px = logicalToPixel(center.x, center.y);
  const { w, h } = nodeDim(type, scale);
  return { x: px.x - w / 2, y: px.y - h / 2, width: w, height: h };
}

export function sideAnchor(b: Bounds, side: Side): { x: number; y: number } {
  switch (side) {
    case 'top':    return { x: b.x + b.width / 2, y: b.y };
    case 'bottom': return { x: b.x + b.width / 2, y: b.y + b.height };
    case 'left':   return { x: b.x, y: b.y + b.height / 2 };
    case 'right':  return { x: b.x + b.width, y: b.y + b.height / 2 };
  }
}

// Clamp negative coords; nudge nodes sharing exact center by 2 cells right
export function normalizeCoords<
  T extends { id: string; type: string; center: { x: number; y: number }; scale?: number },
>(nodes: T[]): T[] {
  const seen = new Map<string, number>();
  return nodes.map(n => {
    const cx = Math.max(0, n.center.x);
    const cy = Math.max(0, n.center.y);
    const key = `${cx},${cy}`;
    const count = seen.get(key) ?? 0;
    seen.set(key, count + 1);
    return { ...n, center: { x: cx + count * 2, y: cy } };
  });
}
