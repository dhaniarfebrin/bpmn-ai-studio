import { bottom, contains, inflate, midX, midY, overlaps, right, routeHits, type Box, type Pt } from './geometry';
import { labelSize } from './labelText';
import { labelledShape, placeLabel, type Plane, type Shape } from './model';

const GAP = 7;
const SIDE = 5;
const PAD = 1;

// A spot is free when no shape, edge or other label touches it.
export function isFree(plane: Plane, rect: Box, ownId: string): boolean {
  const room = inflate(rect, PAD);
  return (
    !plane.shapes.some((s) => !s.container && !(s.expanded && contains(s.box, rect)) && overlaps(room, s.box)) &&
    !plane.edges.some((e) => routeHits(e.pts, room)) &&
    ![...plane.labels].some(([id, other]) => id !== ownId && overlaps(room, other))
  );
}

// Smallest lane, pool or open subprocess around the shape: its label should stay inside.
function homeOf(plane: Plane, shape: Shape): Box | undefined {
  const homes = plane.shapes.filter(
    (s) => ((s.container && s.el.$type !== 'bpmn:Group') || s.expanded) && contains(s.box, shape.box),
  );
  return homes.sort((a, b) => a.box.width * a.box.height - b.box.width * b.box.height)[0]?.box;
}

// Below the shape, else above, else to the right, else to the left, and last beside the line that
// leaves the middle of the top or bottom. bpmn-js keeps the middle and the top of a label box, so
// below never depends on how many lines the text takes.
function aroundShape(b: Box, text: string): Box[] {
  const { width, height } = labelSize(text);
  const across = midX(b) - width / 2;
  const beside = (y: number) => [
    { x: midX(b) + SIDE, y, width, height },
    { x: midX(b) - SIDE - width, y, width, height },
  ];
  return [
    { x: across, y: bottom(b) + GAP, width, height },
    { x: across, y: b.y - GAP - height, width, height },
    { x: right(b) + GAP, y: midY(b) - height / 2, width, height },
    { x: b.x - GAP - width, y: midY(b) - height / 2, width, height },
    ...beside(bottom(b) + 2),
    ...beside(b.y - 2 - height),
  ];
}

// Beside the first segment of a route: right then left of a vertical one, above then below a
// horizontal one.
export function besideSegment(a: Pt, b: Pt, text: string): Box[] {
  const { width, height } = labelSize(text);
  if (Math.abs(a.x - b.x) < 0.5) {
    const y = (a.y + b.y) / 2 - height / 2;
    return [
      { x: a.x + SIDE, y, width, height },
      { x: a.x - SIDE - width, y, width, height },
    ];
  }
  const x = (a.x + b.x) / 2 - width / 2;
  return [
    { x, y: a.y - SIDE - height, width, height },
    { x, y: a.y + SIDE, width, height },
  ];
}

// The first free spot for the label of `shape`, inside its lane or pool when one allows it.
export function labelSpot(plane: Plane, shape: Shape): Box | undefined {
  const spots = aroundShape(shape.box, shape.el.name ?? '');
  const home = homeOf(plane, shape);
  const free = spots.filter((spot) => isFree(plane, spot, shape.id));
  return free.find((s) => !home || contains(home, s)) ?? free[0];
}

// A flow name on a shape, a line or another name moves beside its route: the first free spot
// along the segments, from the start of the flow.
export function placeEdgeLabels(plane: Plane): void {
  for (const edge of plane.edges) {
    const room = plane.labels.get(edge.id);
    if (!edge.name || !room || isFree(plane, room, edge.id)) continue;
    const spot = edge.pts
      .slice(1)
      .flatMap((p, i) => besideSegment(edge.pts[i], p, edge.name))
      .find((rect) => isFree(plane, rect, edge.id));
    if (spot) placeLabel(plane, edge.id, edge.pe, spot);
  }
}

export function placeShapeLabels(plane: Plane): void {
  for (const shape of plane.shapes.filter(labelledShape)) {
    const library = plane.pending.get(shape.id);
    plane.pending.delete(shape.id);
    if (library) plane.labels.set(shape.id, library);
    const spot = labelSpot(plane, shape);
    if (spot) placeLabel(plane, shape.id, shape.pe, spot);
  }
}

// Labels that sit on a shape, an edge or another label.
export function clashingLabels(plane: Plane): Set<string> {
  const all = new Map([...plane.pending, ...plane.labels]);
  const clashes = new Set<string>();
  for (const [id, rect] of all) {
    const hit =
      plane.shapes.some((s) => !s.container && !(s.expanded && contains(s.box, rect)) && overlaps(rect, s.box)) ||
      plane.edges.some((e) => routeHits(e.pts, rect)) ||
      [...all].some(([other, box]) => other !== id && overlaps(rect, box));
    if (hit) clashes.add(id);
  }
  return clashes;
}
