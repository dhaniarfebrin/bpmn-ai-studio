import { bottom, contains, inflate, midX, midY, overlaps, right, routeHits, routesOverlap, type Box, type Pt } from './geometry';
import { labelSpot } from './labels';
import { labelledShape, placeLabel, type Edge, type Plane, type Shape } from './model';

// bpmn-auto-layout places data objects, data stores and text annotations once the flows are
// routed, a fixed gap above or below their step, and draws the association from middle to middle.
// A flow that leaves that side of the step can then run through the artifact, an artifact set off
// to the side gets a slanted association, and its name may find no free spot. Such an artifact
// first keeps its place with a straight association, else moves to the first free spot beside its
// step (below, above, right, left, a little further out each round) with a straight association.
// No free spot: it stays.

const ARTIFACTS = ['bpmn:DataObjectReference', 'bpmn:DataStoreReference', 'bpmn:TextAnnotation'];
const GAPS = [20, 40, 60, 80];
const CLEAR = 6;
const MIN_SHARED = 10;
const STEP = 10;

const round = (v: number) => Math.round(v);
const diagonal = (pts: Pt[]) =>
  pts.some((p, i) => i > 0 && Math.abs(p.x - pts[i - 1].x) > 0.5 && Math.abs(p.y - pts[i - 1].y) > 0.5);
// Events and gateways are met at a vertex of their outline, other shapes anywhere on a side.
const pointy = (s: Shape) => s.el.$type.endsWith('Event') || s.el.$type.endsWith('Gateway');

// One straight line from the artifact box `a` to its step, or null when they do not face each other.
function straightLink(a: Box, owner: Shape): [Pt, Pt] | null {
  const o = owner.box;
  const x0 = Math.max(a.x, o.x);
  const x1 = Math.min(right(a), right(o));
  if (x1 - x0 >= MIN_SHARED && (bottom(a) <= o.y || bottom(o) <= a.y)) {
    const x = pointy(owner) ? midX(o) : round((x0 + x1) / 2);
    if (x < a.x || x > right(a)) return null;
    return bottom(a) <= o.y ? [{ x, y: bottom(a) }, { x, y: o.y }] : [{ x, y: a.y }, { x, y: bottom(o) }];
  }
  const y0 = Math.max(a.y, o.y);
  const y1 = Math.min(bottom(a), bottom(o));
  if (y1 - y0 >= MIN_SHARED && (right(a) <= o.x || right(o) <= a.x)) {
    const y = pointy(owner) ? midY(o) : round((y0 + y1) / 2);
    if (y < a.y || y > bottom(a)) return null;
    return right(a) <= o.x ? [{ x: right(a), y }, { x: o.x, y }] : [{ x: a.x, y }, { x: right(o), y }];
  }
  return null;
}

// Starts along one side of the step, centred first, then sliding out while the two still face
// each other.
function slide(lo: number, size: number, length: number): number[] {
  const centred = round(lo + length / 2 - size / 2);
  const out: number[] = [];
  for (let at = lo - size + MIN_SHARED; at <= lo + length - MIN_SHARED; at += STEP) out.push(at);
  return [centred, ...out.sort((p, q) => Math.abs(p - centred) - Math.abs(q - centred))];
}

function spots(a: Box, o: Box): Box[] {
  const { width, height } = a;
  const xs = slide(o.x, width, o.width);
  const ys = slide(o.y, height, o.height);
  return GAPS.flatMap((gap) => [
    ...xs.map((x) => ({ x, y: bottom(o) + gap, width, height })),
    ...xs.map((x) => ({ x, y: o.y - gap - height, width, height })),
    ...ys.map((y) => ({ x: right(o) + gap, y, width, height })),
    ...ys.map((y) => ({ x: o.x - gap - width, y, width, height })),
  ]);
}

// Smallest lane, pool or open subprocess around the step: the artifact stays inside it.
function homeOf(plane: Plane, owner: Shape): Box | undefined {
  const homes = plane.shapes.filter(
    (s) => s !== owner && ((s.container && s.el.$type !== 'bpmn:Group') || s.expanded) && contains(s.box, owner.box),
  );
  return homes.sort((p, q) => p.box.width * p.box.height - q.box.width * q.box.height)[0]?.box;
}

// Shapes the artifact or its association must stay clear of.
const blocks = (plane: Plane, art: Shape, box: Box) =>
  plane.shapes.filter((s) => s !== art && !s.container && !(s.expanded && contains(s.box, box)));

function fits(plane: Plane, art: Shape, link: Edge, owner: Shape, box: Box, line: Pt[]): boolean {
  const room = inflate(box, CLEAR);
  const others = plane.edges.filter((e) => e !== link);
  const home = homeOf(plane, owner);
  return (
    (!home || contains(home, box)) &&
    !blocks(plane, art, box).some((s) => overlaps(room, s.box) || (s !== owner && routeHits(line, s.box))) &&
    !others.some((e) => routeHits(e.pts, room) || routesOverlap(line, e.pts)) &&
    ![...plane.pending, ...plane.labels].some(([id, rect]) => id !== art.id && (overlaps(room, rect) || routeHits(line, rect)))
  );
}

// The artifact is in the way of a flow, on a shape, hangs on a slanted or blocked association, or
// has no room for its name.
function misplaced(plane: Plane, art: Shape, link: Edge, owner: Shape): boolean {
  return (
    diagonal(link.pts) ||
    blocks(plane, art, art.box).some((s) => overlaps(art.box, s.box) || (s !== owner && routeHits(link.pts, s.box))) ||
    plane.edges.some((e) => e !== link && routeHits(e.pts, art.box)) ||
    (labelledShape(art) && !labelSpot(plane, art))
  );
}

function settle(plane: Plane, art: Shape, link: Edge, owner: Shape): void {
  const fromArt = link.source === art;
  const options = [art.box, ...spots(art.box, owner.box)];
  for (const box of options) {
    const line = straightLink(box, owner);
    if (!line || !fits(plane, art, link, owner, box, line)) continue;
    const [dx, dy] = [box.x - art.box.x, box.y - art.box.y];
    art.box.x += dx;
    art.box.y += dy;
    // A named artifact also needs room for its name there.
    if (labelledShape(art) && !labelSpot(plane, art)) {
      art.box.x -= dx;
      art.box.y -= dy;
      continue;
    }
    // Its label moves along; placing the labels later may find it a better spot.
    const label = plane.pending.get(art.id);
    if (label) {
      plane.pending.set(art.id, { ...label, x: label.x + dx, y: label.y + dy });
      placeLabel(plane, art.id, art.pe, { ...label, x: label.x + dx, y: label.y + dy });
      plane.labels.delete(art.id);
    }
    link.pts = fromArt ? line : [line[1], line[0]];
    plane.movedEdges.add(link);
    return;
  }
}

export function settleArtifacts(plane: Plane): void {
  for (const art of plane.shapes.filter((s) => ARTIFACTS.includes(s.el.$type))) {
    const links = plane.edges.filter((e) => e.source === art || e.target === art);
    const link = links.length === 1 ? links[0] : undefined;
    const owner = link?.source === art ? link?.target : link?.source;
    if (!link || !owner || owner === art || !misplaced(plane, art, link, owner)) continue;
    settle(plane, art, link, owner);
  }
}
