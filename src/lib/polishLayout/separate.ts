import { stepCost, type Avoid } from '../messageRoute';
import { bendsOf, bottom, contains, crossings, inflate, lengthOf, midX, midY, right, routeHits, type Box, type Pt } from './geometry';
import { besideSegment, isBranch, isFree, labelSpot } from './labels';
import { labelledShape, placeLabel, type Edge, type Plane, type Shape } from './model';

// Two sequence flows that run on one line or a few pixels apart (a merge with a long shared trunk,
// a loop back on top of a forward flow), a flow that enters a step on the side where another one
// leaves it, one that crosses or touches another one at its arrowhead, passes a shape closer than
// 10 px, or goes a long way round, read wrong. One of the two keeps its route up to some bend
// and then reaches its end on another side: straight, with one bend, or with a short Z. The new
// route clears every shape, runs on or beside no other flow, crosses no more flows than before and
// never within 15 px of an end; the flow's name and the labels of its ends keep a free spot.
// Message flows are left out: they are routed afterwards around whatever this does.

const BEND = 40;
const STUB = 25;
// Distance kept from other shapes: 20 px when possible, else less.
const CLEARANCES = [20, 10, 4];

type Dock = { p: Pt; vertical: boolean; sign: number };

// Where a flow may meet the shape: the middle of each side, and for a task also 25 px either side of
// the middle of its top and bottom. `sign` is the direction the last segment travels into the shape.
function docks(shape: Shape): Dock[] {
  const b = shape.box;
  const [cx, cy] = [midX(b), midY(b)];
  const tops = b.width >= 80 && !shape.el.$type.endsWith('Gateway') && !shape.el.$type.endsWith('Event') ? [cx, cx - 25, cx + 25] : [cx];
  return [
    { p: { x: b.x, y: cy }, vertical: false, sign: 1 },
    { p: { x: right(b), y: cy }, vertical: false, sign: -1 },
    ...tops.map((x) => ({ p: { x, y: b.y }, vertical: true, sign: 1 })),
    ...tops.map((x) => ({ p: { x, y: bottom(b) }, vertical: true, sign: -1 })),
  ];
}

// From q into the dock: straight, with one bend, or with a Z.
function tails(q: Pt, d: Dock): Pt[][] {
  const along = (p: Pt) => (d.vertical ? p.y : p.x);
  const across = (p: Pt) => (d.vertical ? p.x : p.y);
  const pt = (a: number, c: number): Pt => (d.vertical ? { x: c, y: a } : { x: a, y: c });
  const room = (along(d.p) - along(q)) * d.sign;
  const routes: Pt[][] = [];
  if (across(q) === across(d.p) && room > 0) routes.push([q, d.p]);
  if (room >= 20) routes.push([q, pt(along(q), across(d.p)), d.p]);
  // The Z turns halfway when there is room (clear of both ends), else STUB px before the shape.
  const half = Math.round((along(q) + along(d.p)) / 2);
  const turns = room >= 2 * STUB ? [half, along(d.p) - d.sign * STUB] : [along(d.p) - d.sign * STUB];
  for (const turn of turns) routes.push([q, pt(turn, across(q)), pt(turn, across(d.p)), d.p]);
  return routes;
}

// Orthogonal, no zero-length or doubled-back segment; collinear points merged.
function clean(pts: Pt[]): Pt[] | null {
  const out: Pt[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (last && last.x === p.x && last.y === p.y) continue;
    if (last && last.x !== p.x && last.y !== p.y) return null;
    const prev = out[out.length - 2];
    if (prev && last && (prev.x === last.x) === (last.x === p.x) && (prev.y === last.y) === (last.y === p.y)) {
      const forward = (p.x - last.x) * (last.x - prev.x) + (p.y - last.y) * (last.y - prev.y) > 0;
      if (!forward) return null;
      out[out.length - 1] = p;
      continue;
    }
    out.push(p);
  }
  return out.length >= 2 ? out : null;
}

// The segment leaves the shape outwards, not along or into it.
const outward = (box: Box, a: Pt, b: Pt) => {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const p = { x: a.x + (b.x - a.x) / len, y: a.y + (b.y - a.y) / len };
  return p.x < box.x || p.x > right(box) || p.y < box.y || p.y > bottom(box);
};

const sideOf = (b: Box, p: Pt) =>
  Math.abs(p.y - b.y) < 1 ? 'top' : Math.abs(p.y - bottom(b)) < 1 ? 'bottom' : Math.abs(p.x - b.x) < 1 ? 'left' : Math.abs(p.x - right(b)) < 1 ? 'right' : '';

// Whether a flow meeting `shape` at p (arriving when `arriving`) shares that side with a flow going
// the other way. Gateways are left out: their vertices are handled in gateways.ts.
function clash(others: Edge[], shape: Shape, p: Pt, arriving: boolean): boolean {
  const side = sideOf(shape.box, p);
  if (!side || shape.el.$type.endsWith('Gateway')) return false;
  return others.some((e) =>
    arriving ? e.source === shape && sideOf(shape.box, e.pts[0]) === side : e.target === shape && sideOf(shape.box, e.pts[e.pts.length - 1]) === side,
  );
}

function cost(pts: Pt[], blocks: Box[], avoid: Avoid): number {
  if (blocks.some((b) => routeHits(pts, b))) return Infinity;
  let sum = lengthOf(pts) + bendsOf(pts) * BEND;
  for (let i = 1; i < pts.length && sum < Infinity; i++) {
    sum += stepCost(pts[i - 1], pts[i], avoid, i === pts.length - 1 ? pts[i] : undefined);
  }
  return sum;
}

function separate(plane: Plane, edge: Edge, flows: Edge[]): boolean {
  const { source, target } = edge;
  if (!source || !target || source === target) return false;
  const others = flows.filter((e) => e !== edge);
  const lenient: Avoid = { routes: others.map((e) => e.pts), rails: [], xs: [], ys: [], apart: 13 };
  // Its ends and a subprocess around one are not in the way; a host or boundary event tied to one
  // may be close, but not crossed.
  const host = (x: Shape) => (x.el.attachedToRef as { id?: string } | undefined)?.id;
  const pair = [source, target];
  const blocking = plane.shapes.filter((s) => !s.container && !pair.some((end) => s === end || (s.expanded && contains(s.box, end.box))));
  const tied = (s: Shape) => pair.some((end) => host(end) === s.id || host(s) === end.id);
  const blocks = (clearance: number) => blocking.map((s) => inflate(s.box, tied(s) ? 0 : clearance));
  // Nothing to do for a flow 10 px from every shape and 13 px from every flow, crossing or touching
  // none at an end, not on a side another flow uses the other way, and not a long way round (more
  // than twice the distance between its ends, plus 200 px).
  const gap = Math.abs(midX(source.box) - midX(target.box)) + Math.abs(midY(source.box) - midY(target.box));
  const roundabout = lengthOf(edge.pts) > 2 * gap + 200;
  const sameSide = clash(others, target, edge.pts[edge.pts.length - 1], true) || clash(others, source, edge.pts[0], false);
  if (!roundabout && !sameSide && cost(edge.pts, blocks(10), lenient) < Infinity) return false;
  // Only a flow on another flow's line or crossing it at an end may end up close to a shape.
  const severe = sameSide || cost(edge.pts, blocks(0), { ...lenient, apart: 3 }) === Infinity;
  const clearances = CLEARANCES.filter((c) => severe || c >= 10);

  const crossed = (pts: Pt[]) => others.reduce((sum, e) => sum + crossings(pts, e.pts), 0);
  // Branch names are placed again afterwards from the routes alone (placeBranchLabels), so where
  // they sit now must not decide the route: a second polish would see them elsewhere.
  const ends = new Set([edge.id, source.id, target.id, ...plane.edges.filter(isBranch).map((e) => e.id)]);
  const labels = [...plane.pending, ...plane.labels].filter(([id]) => !ends.has(id)).map(([, box]) => inflate(box, 1));
  // Where another flow already meets a shape, this one does not.
  const taken = others.flatMap((e) => [e.pts[0], e.pts[e.pts.length - 1]]);
  const free = (p: Pt) => !taken.some((t) => Math.hypot(t.x - p.x, t.y - p.y) < 8);
  const strict: Avoid = { ...lenient, apart: undefined };
  // A long way round may trade for one crossing.
  const limit = crossed(edge.pts) + (roundabout ? 1 : 0);
  let best: { pts: Pt[]; score: number } | undefined;
  for (const leaving of [false, true]) {
    // Re-route the end at the target; for the source, work on the reversed route.
    const pts = leaving ? [...edge.pts].reverse() : edge.pts;
    const [end, start] = leaving ? [source, target] : [target, source];
    // Flows read left to right: never into the right side of the target or out of the left side of
    // the source (a dock with sign -1 / 1 on a vertical side).
    const backward = (d: Dock) => !d.vertical && d.sign === (leaving ? 1 : -1);
    for (const dock of docks(end).filter((d) => free(d.p) && !backward(d) && !clash(others, end, d.p, !leaving))) {
      for (let keep = pts.length - 2; keep >= 0; keep--) {
        // Turn at the kept bend, or STUB px after the bend before it.
        const [a, b] = [pts[keep - 1], pts[keep]];
        const len = a ? Math.hypot(b.x - a.x, b.y - a.y) : 0;
        const starts = len > 2 * STUB ? [b, { x: a.x + ((b.x - a.x) * STUB) / len, y: a.y + ((b.y - a.y) * STUB) / len }] : [b];
        for (const tail of starts.flatMap((q) => tails(q, dock))) {
          const route = clean([...pts.slice(0, keep), ...tail]);
          if (!route || route.length < 2) continue;
          if (!outward(start.box, route[0], route[1]) || !outward(end.box, route[route.length - 1], route[route.length - 2])) continue;
          // Only the first and last segments touch the ends.
          if (route.length > 2 && (routeHits(route.slice(1), start.box) || routeHits(route.slice(0, -1), end.box))) continue;
          const forward = leaving ? [...route].reverse() : route;
          if (labels.some((box) => routeHits(forward, box))) continue;
          const n = crossed(forward);
          if (n > limit) continue;
          for (const clearance of clearances) {
            const c = cost(forward, blocks(clearance), strict);
            if (c === Infinity) continue;
            const score = c + n * 1000 + (CLEARANCES[0] - clearance) * 10;
            if (!best || score < best.score) best = { pts: forward, score };
            break;
          }
        }
      }
    }
  }
  const old = edge.pts;
  if (!best || JSON.stringify(best.pts) === JSON.stringify(old)) return false;
  edge.pts = best.pts;
  const spot = edge.name
    ? edge.pts
        .slice(1)
        .flatMap((p, i) => besideSegment(edge.pts[i], p, edge.name))
        .find((rect) => isFree(plane, rect, edge.id))
    : undefined;
  if ((edge.name && !spot) || [source, target].some((s) => labelledShape(s) && !labelSpot(plane, s))) {
    edge.pts = old;
    return false;
  }
  if (spot) placeLabel(plane, edge.id, edge.pe, spot);
  plane.movedEdges.add(edge);
  return true;
}

// A flow that moves can free a side or a dock for one handled before it, so passes repeat until
// nothing moves (at most PASSES).
const PASSES = 5;

export function separateFlows(plane: Plane): void {
  const flows = plane.edges.filter((e) => e.el.$type !== 'bpmn:MessageFlow');
  const sequence = flows.filter((e) => e.el.$type === 'bpmn:SequenceFlow');
  for (let pass = 0; pass < PASSES; pass++) {
    let moved = false;
    for (const edge of sequence) moved = separate(plane, edge, flows) || moved;
    if (!moved) return;
  }
}
