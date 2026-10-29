import {
  bendsOf,
  bottom,
  contains,
  crossings,
  inflate,
  lengthOf,
  midX,
  midY,
  right,
  routeHits,
  routesOverlap,
  type Pt,
} from './geometry';
import { besideSegment, isFree, labelSpot } from './labels';
import { labelledShape, placeLabel, type Edge, type Plane, type Shape } from './model';

const MIN_LEG = 20;
const CLEARANCE = 4;

// The auto-layout leaves a split gateway by one vertex for every branch, so the branches share a
// stretch of line and look merged. All but the straightest branch leave by the top or bottom
// vertex instead, with one bend, and a merge gateway gets the same on its incoming side.

// From the top or bottom vertex of `g` to the facing side of `other`, which sits to the side of
// the vertex and well above or below it.
function lRoute(g: Shape, other: Shape): Pt[] | null {
  const x = midX(g.box);
  const y = midY(other.box);
  const up = y <= g.box.y - MIN_LEG;
  if (!up && y < bottom(g.box) + MIN_LEG) return null;
  const from = { x, y: up ? g.box.y : bottom(g.box) };
  if (other.box.x >= x + MIN_LEG) return [from, { x, y }, { x: other.box.x, y }];
  if (right(other.box) <= x - MIN_LEG) return [from, { x, y }, { x: right(other.box), y }];
  return null;
}

const heading = (a: Pt, b: Pt) => `${Math.sign(b.x - a.x)},${Math.sign(b.y - a.y)}`;

// Where the flow meets the gateway: its first segment (leaving) or its last one (arriving).
const atGateway = (edge: Edge, leaving: boolean): Pt[] => (leaving ? edge.pts : [...edge.pts].reverse());

function reroute(plane: Plane, edge: Edge, fromGateway: Pt[], leaving: boolean): boolean {
  const { source, target } = edge;
  if (!source || !target) return false;
  const route = leaving ? fromGateway : [...fromGateway].reverse();
  const blocks = plane.shapes.filter(
    (s) =>
      !s.container &&
      s !== source &&
      s !== target &&
      !(s.expanded && contains(s.box, source.box) && contains(s.box, target.box)),
  );
  if (blocks.some((b) => routeHits(route, inflate(b.box, CLEARANCE)))) return false;
  const others = plane.edges.filter((e) => e !== edge);
  if (others.some((e) => routesOverlap(route, e.pts))) return false;
  const crossed = (pts: Pt[]) => others.reduce((sum, e) => sum + crossings(pts, e.pts), 0);
  if (crossed(route) > crossed(edge.pts)) return false;
  // The labels of its two ends are placed again later; every other label must stay clear.
  const ends = new Set([edge.id, source.id, target.id]);
  const labels = [...plane.pending, ...plane.labels];
  if (labels.some(([id, rect]) => !ends.has(id) && routeHits(route, inflate(rect, 1)))) return false;

  const undo = {
    pts: edge.pts,
    label: plane.labels.get(edge.id),
    moved: plane.movedLabels.get(edge.pe),
    movedEdge: plane.movedEdges.has(edge),
  };
  const restore = <K, V>(map: Map<K, V>, key: K, value: V | undefined) => (value ? map.set(key, value) : map.delete(key));
  edge.pts = route;
  const spot = edge.name
    ? besideSegment(fromGateway[0], fromGateway[1], edge.name).find((s) => isFree(plane, s, edge.id))
    : undefined;
  if (spot) placeLabel(plane, edge.id, edge.pe, spot);
  plane.movedEdges.add(edge);
  // Both ends keep a spot for their own label, and the flow keeps one for its name.
  if ((edge.name && !spot) || [source, target].some((end) => labelledShape(end) && !labelSpot(plane, end))) {
    edge.pts = undo.pts;
    restore(plane.labels, edge.id, undo.label);
    restore(plane.movedLabels, edge.pe, undo.moved);
    if (!undo.movedEdge) plane.movedEdges.delete(edge);
    return false;
  }
  return true;
}

// Re-routes every branch of the group except `keep`; returns how many moved.
function spread(plane: Plane, gateway: Shape, group: Edge[], keep: Edge, leaving: boolean): number {
  let moved = 0;
  for (const edge of group) {
    const other = leaving ? edge.target : edge.source;
    const route = other && other !== gateway ? lRoute(gateway, other) : null;
    if (edge !== keep && route && reroute(plane, edge, route, leaving)) moved += 1;
  }
  return moved;
}

// Which branch stays is open: the straightest first, but when its siblings then cannot all leave
// (a vertex they need is taken) another branch may stay instead. Ties keep the diagram's order.
function untangleGroup(plane: Plane, gateway: Shape, group: Edge[], leaving: boolean): void {
  const ranked = [...group].sort((a, b) => bendsOf(a.pts) - bendsOf(b.pts) || lengthOf(a.pts) - lengthOf(b.pts));
  let best: { keep: Edge; moved: number } | undefined;
  for (const keep of ranked) {
    const saved = { pts: group.map((e) => e.pts), labels: new Map(plane.labels), edges: new Set(plane.movedEdges), moved: new Map(plane.movedLabels) };
    const moved = spread(plane, gateway, group, keep, leaving);
    if (moved === group.length - 1) return;
    if (!best || moved > best.moved) best = { keep, moved };
    group.forEach((e, i) => (e.pts = saved.pts[i]));
    Object.assign(plane, { labels: saved.labels, movedEdges: saved.edges, movedLabels: saved.moved });
  }
  if (best && best.moved > 0) spread(plane, gateway, group, best.keep, leaving);
}

function untangle(plane: Plane, gateway: Shape, flows: Edge[], leaving: boolean): void {
  const groups = new Map<string, Edge[]>();
  for (const edge of flows) {
    const pts = atGateway(edge, leaving);
    const key = `${pts[0].x},${pts[0].y},${heading(pts[0], pts[1])}`;
    groups.set(key, [...(groups.get(key) ?? []), edge]);
  }
  for (const group of groups.values()) if (group.length > 1) untangleGroup(plane, gateway, group, leaving);
}

export function untangleGateways(plane: Plane): void {
  const flows = plane.edges.filter((e) => e.el.$type === 'bpmn:SequenceFlow');
  for (const gateway of plane.shapes.filter((s) => s.el.$type.endsWith('Gateway'))) {
    untangle(plane, gateway, flows.filter((e) => e.source === gateway), true);
    untangle(plane, gateway, flows.filter((e) => e.target === gateway), false);
  }
}
