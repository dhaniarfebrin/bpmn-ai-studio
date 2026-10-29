import type { LayoutQuality } from '../layoutQuality';
import { inflate, routeHits, type Pt } from '../polishLayout/geometry';
import type { Plane } from '../polishLayout/model';

const TRACK = 12;
const ARROW = 15;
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

// Flows that read as one line (more than TRACK px on the same line), as a double track (side by
// side, up to TRACK px apart, for more than TRACK px), or that cross another flow within ARROW px
// of its arrowhead; once per pair of flows. A message flow through a pool that is neither its
// source's nor its target's is a hard defect.
export function measureEdges(plane: Plane, owner: Map<string, string>, q: LayoutQuality): void {
  const flows = plane.edges.filter((e) => e.el.$type !== 'bpmn:Association');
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
      if (crossingPoints(a.pts, b.pts).some((p) => heads.some((h) => Math.hypot(h.x - p.x, h.y - p.y) < ARROW))) note('arrowCrossings');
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
