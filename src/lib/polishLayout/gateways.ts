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
// A dock beside a vertex sits 18 px from it, like the engine's (GatewayDocks.js), so the two lines
// do not read as one double track; 12 px only where the 18 px spot is taken (by the engine's dock).
const DOCKS = [18, 12];
const MIN_GAP = 8;

// The auto-layout leaves a split gateway by one vertex for every branch, so the branches share a
// stretch of line and look merged. All but the straightest branch leave by the top or bottom
// vertex instead, with one bend, or by a free left or right vertex over a Z, and a merge gateway
// gets the same on its incoming side. When no vertex is free, the branch docks on the slanted
// edge beside a vertex, so it runs next to the other one instead of on it: as an L or Z of its
// own, or else on its old route with only the shared first segment moved beside the sibling's.

// `off` slides the dock along the slanted edge: the point on the outline of the diamond at
// that distance from the vertex line.
const inset = (half: number, otherHalf: number, off: number) => Math.round(half * (1 - Math.abs(off) / otherHalf));

// From the top or bottom of `g` to the facing side of `other`, which sits to the side of the
// gateway and well above or below it.
function lRoute(g: Shape, other: Shape, off = 0): Pt[] | null {
  const x = midX(g.box) + off;
  const y = midY(other.box);
  const up = y <= g.box.y - MIN_LEG;
  if (!up && y < bottom(g.box) + MIN_LEG) return null;
  const dy = inset(g.box.height / 2, g.box.width / 2, off);
  const from = { x, y: midY(g.box) + (up ? -dy : dy) };
  if (other.box.x >= x + MIN_LEG) return [from, { x, y }, { x: other.box.x, y }];
  if (right(other.box) <= x - MIN_LEG) return [from, { x, y }, { x: right(other.box), y }];
  return null;
}

// From the left or right side of `g` to the facing side of `other`, which sits well to that side
// of the gateway and on another row: along the row, over in the gap between them, then in.
function zRoute(g: Shape, other: Shape, off = 0): Pt[] | null {
  const gy = midY(g.box) + off;
  const y = midY(other.box);
  const east = other.box.x >= right(g.box) + 2 * MIN_LEG;
  if (Math.abs(y - gy) < MIN_LEG || !(east || right(other.box) <= g.box.x - 2 * MIN_LEG)) return null;
  const dx = inset(g.box.width / 2, g.box.height / 2, off);
  const from = { x: midX(g.box) + (east ? dx : -dx), y: gy };
  const to = { x: east ? other.box.x : right(other.box), y };
  const x = Math.round((from.x + to.x) / 2);
  return [from, { x, y: gy }, { x, y }, to];
}

// The same route with its first segment moved to a dock beside the vertex it leaves, parallel to
// the sibling it shared that segment with; the rest of the route stays.
function besideRoute(g: Shape, pts: Pt[], off: number): Pt[] | null {
  if (pts.length < 3) return null;
  const [p0, p1, p2] = pts;
  const flat = Math.abs(p0.y - p1.y) < 0.5;
  if (flat === Math.abs(p1.y - p2.y) < 0.5) return null;
  if (flat) {
    const dx = inset(g.box.width / 2, g.box.height / 2, off);
    const from = { x: midX(g.box) + (p0.x > midX(g.box) ? dx : -dx), y: midY(g.box) + off };
    return [from, { x: p1.x, y: from.y }, ...pts.slice(2)];
  }
  const dy = inset(g.box.height / 2, g.box.width / 2, off);
  const from = { x: midX(g.box) + off, y: midY(g.box) + (p0.y > midY(g.box) ? dy : -dy) };
  return [from, { x: from.x, y: p1.y }, ...pts.slice(2)];
}

// The vertices, or the docks beside them (on the side of the other shape first).
function candidates(g: Shape, other: Shape, docks: boolean): Pt[][] {
  const routes = docks
    ? DOCKS.flatMap((dock) => {
        const sx = midX(other.box) > midX(g.box) ? dock : -dock;
        const sy = midY(other.box) > midY(g.box) ? dock : -dock;
        return [lRoute(g, other, sx), lRoute(g, other, -sx), zRoute(g, other, sy), zRoute(g, other, -sy)];
      })
    : [lRoute(g, other), zRoute(g, other)];
  return routes.filter((route): route is Pt[] => !!route);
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
  // Message flows are routed afterwards (messageFlows.ts) around whatever the branches do.
  const messages = new Set(plane.edges.filter((e) => e.el.$type === 'bpmn:MessageFlow').map((e) => e.id));
  const others = plane.edges.filter((e) => e !== edge && !messages.has(e.id));
  if (others.some((e) => routesOverlap(route, e.pts))) return false;
  // Where it meets the gateway it keeps its distance from every other flow that does.
  const gateway = leaving ? source : target;
  const meets = others.flatMap((e) => (e.source === gateway ? [e.pts[0]] : e.target === gateway ? [e.pts[e.pts.length - 1]] : []));
  if (meets.some((p) => Math.hypot(p.x - fromGateway[0].x, p.y - fromGateway[0].y) < MIN_GAP)) return false;
  const crossed = (pts: Pt[]) => others.reduce((sum, e) => sum + crossings(pts, e.pts), 0);
  if (crossed(route) > crossed(edge.pts)) return false;
  // The labels of its two ends are placed again later; every other label must stay clear.
  const ends = new Set([edge.id, source.id, target.id]);
  const labels = [...plane.pending, ...plane.labels].filter(([id]) => !messages.has(id));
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
function spread(plane: Plane, gateway: Shape, group: Edge[], keep: Edge, leaving: boolean, docks: boolean): number {
  let moved = 0;
  for (const edge of group) {
    const other = leaving ? edge.target : edge.source;
    const routes = other && other !== gateway ? candidates(gateway, other, docks) : [];
    if (docks) {
      const pts = atGateway(edge, leaving);
      routes.push(...DOCKS.flatMap((dock) => [dock, -dock]).map((off) => besideRoute(gateway, pts, off)).filter((r): r is Pt[] => !!r));
    }
    if (edge !== keep && routes.some((route) => reroute(plane, edge, route, leaving))) moved += 1;
  }
  return moved;
}

// Which branch stays is open: the straightest first, but when its siblings then cannot all leave
// (a vertex they need is taken) another branch may stay instead. Ties keep the diagram's order.
function untangleGroup(plane: Plane, gateway: Shape, group: Edge[], leaving: boolean, docks: boolean): number {
  const ranked = [...group].sort((a, b) => bendsOf(a.pts) - bendsOf(b.pts) || lengthOf(a.pts) - lengthOf(b.pts));
  let best: { keep: Edge; moved: number } | undefined;
  for (const keep of ranked) {
    const saved = { pts: group.map((e) => e.pts), labels: new Map(plane.labels), edges: new Set(plane.movedEdges), moved: new Map(plane.movedLabels) };
    const moved = spread(plane, gateway, group, keep, leaving, docks);
    if (moved === group.length - 1) return moved;
    if (!best || moved > best.moved) best = { keep, moved };
    group.forEach((e, i) => (e.pts = saved.pts[i]));
    Object.assign(plane, { labels: saved.labels, movedEdges: saved.edges, movedLabels: saved.moved });
  }
  return best && best.moved > 0 ? spread(plane, gateway, group, best.keep, leaving, docks) : 0;
}

// Returns how many branches moved; a group that lost only some of its siblings is judged again.
function untangle(plane: Plane, gateway: Shape, flows: Edge[], leaving: boolean, docks: boolean): number {
  const groups = new Map<string, Edge[]>();
  for (const edge of flows) {
    const pts = atGateway(edge, leaving);
    const key = `${pts[0].x},${pts[0].y},${heading(pts[0], pts[1])}`;
    groups.set(key, [...(groups.get(key) ?? []), edge]);
  }
  let moved = 0;
  for (const group of groups.values()) if (group.length > 1) moved += untangleGroup(plane, gateway, group, leaving, docks);
  return moved;
}

// Free vertices are used up before any branch docks beside one.
export function untangleGateways(plane: Plane): void {
  const flows = plane.edges.filter((e) => e.el.$type === 'bpmn:SequenceFlow');
  for (const docks of [false, true]) {
    for (const gateway of plane.shapes.filter((s) => s.el.$type.endsWith('Gateway'))) {
      for (const leaving of [true, false]) {
        const mine = flows.filter((e) => (leaving ? e.source : e.target) === gateway);
        while (untangle(plane, gateway, mine, leaving, docks) > 0);
      }
    }
  }
}
