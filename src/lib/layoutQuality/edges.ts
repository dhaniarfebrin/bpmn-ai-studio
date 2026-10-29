import type { LayoutQuality } from '../layoutQuality';
import { contains, inflate, lengthOf, routeHits, type Box, type Pt } from '../polishLayout/geometry';
import type { Edge, El, Plane, Shape } from '../polishLayout/model';

const TRACK = 12;
const ARROW = 15;
const HUG = 10;
const TOUCH = 6;
type Seg = [Pt, Pt];
const segs = (pts: Pt[]): Seg[] => pts.slice(1).map((p, i): Seg => [pts[i], p]);
const isFlat = (s: Seg) => Math.abs(s[0].y - s[1].y) < 0.5;
const isUpright = (s: Seg) => Math.abs(s[0].x - s[1].x) < 0.5;

// Two parallel segments: how far apart they are and how long they run side by side.
function sideBySide(a: Seg, b: Seg): { apart: number; along: number } | null {
  const axis = isFlat(a) && isFlat(b) ? 'x' : isUpright(a) && isUpright(b) ? 'y' : undefined;
  if (!axis) return null;
  const across = axis === 'x' ? 'y' : 'x';
  const low = Math.max(Math.min(a[0][axis], a[1][axis]), Math.min(b[0][axis], b[1][axis]));
  const high = Math.min(Math.max(a[0][axis], a[1][axis]), Math.max(b[0][axis], b[1][axis]));
  return { apart: Math.abs(a[0][across] - b[0][across]), along: high - low };
}

const hostOf = (s: Shape | undefined) => (s?.el.attachedToRef as El | undefined)?.id;
const encloses = (outer: Shape, inner: Shape | undefined) => !!inner && outer.expanded && outer !== inner && contains(outer.box, inner.box);
const tiedTo = (s: Shape, edge: Edge) =>
  [edge.source, edge.target].some((end) => end === s || encloses(s, end) || hostOf(end) === s.id || (!!end && hostOf(s) === end.id));

const sideOf = (b: Box, p: Pt) =>
  Math.abs(p.y - b.y) < 1 ? 'top' : Math.abs(p.y - b.y - b.height) < 1 ? 'bottom' : Math.abs(p.x - b.x) < 1 ? 'left' : Math.abs(p.x - b.x - b.width) < 1 ? 'right' : '';

// Crossing points strictly inside both segments.
function crossingPoints(a: Pt[], b: Pt[]): Pt[] {
  const points: Pt[] = [];
  for (const s of segs(a)) {
    for (const t of segs(b)) {
      const [h, v] = isFlat(s) ? [s, t] : [t, s];
      if (!isFlat(h) || !isUpright(v)) continue;
      const p = { x: v[0].x, y: h[0].y };
      const inside = (value: number, u: number, w: number) => value > Math.min(u, w) + 1 && value < Math.max(u, w) - 1;
      if (inside(p.x, h[0].x, h[1].x) && inside(p.y, v[0].y, v[1].y)) points.push(p);
    }
  }
  return points;
}

// A route that passes through (within TOUCH px of) the arrowhead of another flow, away from its
// own ends.
function runsThroughHead(route: Pt[], other: Pt[]): boolean {
  const head = other[other.length - 1];
  const far = (p: Pt) => Math.hypot(p.x - head.x, p.y - head.y) >= TOUCH;
  if (!far(route[0]) || !far(route[route.length - 1])) return false;
  return segs(route).some(([u, v]) => {
    const x = Math.min(Math.max(head.x, Math.min(u.x, v.x)), Math.max(u.x, v.x));
    const y = Math.min(Math.max(head.y, Math.min(u.y, v.y)), Math.max(u.y, v.y));
    return Math.hypot(head.x - x, head.y - y) < TOUCH;
  });
}

// Flows that read as one line (more than TRACK px on the same line), as a double track (side by
// side, up to TRACK px apart, for more than TRACK px), or that cross another flow within ARROW px
// of its arrowhead or run through it; once per pair of flows. A flow that passes within HUG px of a shape that is
// not one of its ends (nor tied to one: its host, its boundary event, a subprocess around it)
// hugs it. A sequence flow longer than twice the distance between its ends plus 200 px is a
// detour. A message flow through a pool that is neither its
// source's nor its target's is a hard defect.
export function measureEdges(plane: Plane, owner: Map<string, string>, q: LayoutQuality): void {
  const flows = plane.edges.filter((e) => e.el.$type !== 'bpmn:Association');
  for (const edge of flows) {
    const [from, to] = [edge.source?.box, edge.target?.box];
    const reach = from && to ? Math.abs(from.x + from.width / 2 - to.x - to.width / 2) + Math.abs(from.y + from.height / 2 - to.y - to.height / 2) : Infinity;
    if (edge.el.$type === 'bpmn:SequenceFlow' && lengthOf(edge.pts) > 2 * reach + 200) {
      q.soft.detours += 1;
      q.notes.push(`detours ${edge.id}`);
    }
    for (const s of plane.shapes.filter((shape) => !shape.container && !tiedTo(shape, edge))) {
      if (routeHits(edge.pts, s.box) || !routeHits(edge.pts, inflate(s.box, HUG))) continue;
      q.soft.shapeHugs += 1;
      q.notes.push(`shapeHugs ${edge.id} ${s.id}`);
    }
  }
  for (let i = 0; i < flows.length; i++) {
    for (let j = i + 1; j < flows.length; j++) {
      const [a, b] = [flows[i], flows[j]];
      let shared = 0;
      let track = 0;
      for (const s of segs(a.pts)) {
        for (const t of segs(b.pts)) {
          const side = sideBySide(s, t);
          if (!side || side.along <= 1) continue;
          if (side.apart < 3) shared += side.along;
          else if (side.apart <= TRACK) track += side.along;
        }
      }
      const pair = `${a.id} ${b.id}`;
      const note = (metric: 'sharedSegments' | 'doubleTracks' | 'arrowCrossings') => {
        q.soft[metric] += 1;
        q.notes.push(`${metric} ${pair}`);
      };
      if (shared > TRACK) note('sharedSegments');
      if (track > TRACK) note('doubleTracks');
      const heads = [a.pts[a.pts.length - 1], b.pts[b.pts.length - 1]];
      const atHead = crossingPoints(a.pts, b.pts).some((p) => heads.some((h) => Math.hypot(h.x - p.x, h.y - p.y) < ARROW));
      if (atHead || runsThroughHead(a.pts, b.pts) || runsThroughHead(b.pts, a.pts)) note('arrowCrossings');
    }
  }
  // A step (not a gateway) that a sequence flow enters on the side where another one leaves it.
  const sequence = plane.edges.filter((e) => e.el.$type === 'bpmn:SequenceFlow');
  for (const shape of plane.shapes.filter((s) => !s.container && !s.el.$type.endsWith('Gateway'))) {
    const sides = (leaving: boolean) =>
      new Set(sequence.filter((e) => (leaving ? e.source : e.target) === shape).map((e) => sideOf(shape.box, leaving ? e.pts[0] : e.pts[e.pts.length - 1])));
    const outs = sides(true);
    for (const side of sides(false)) {
      if (!side || !outs.has(side)) continue;
      q.soft.sameSideFlows += 1;
      q.notes.push(`sameSideFlows ${shape.id} ${side}`);
    }
  }
  const pools = plane.shapes.filter((s) => s.el.$type === 'bpmn:Participant');
  for (const edge of plane.edges.filter((e) => e.el.$type === 'bpmn:MessageFlow')) {
    const ends = [edge.source, edge.target].map((end) => (end ? (owner.get(end.id) ?? end.id) : undefined));
    for (const pool of pools) {
      if (ends.includes(pool.id) || !routeHits(edge.pts, inflate(pool.box, -1))) continue;
      q.hard.messageThroughPool += 1;
      q.defects.push(`messageThroughPool ${edge.id} ${pool.id}`);
    }
  }
}
