import { contains, crossings, routeHits, routesOverlap, type Pt } from './geometry';
import type { Edge, Plane } from './model';

// The library lets a long detour graze a shape (it shrinks obstacles a little before it checks
// them), and validateLayoutXml then rejects the whole layout. Such a flow keeps its route except
// for one inner segment, which moves sideways to a spot that clears the shape without running on
// another flow or touching a flow's name.

const SHIFTS = [10, -10, 20, -20, 30, -30, 40, -40, 50, -50, 60, -60];

const blockers = (plane: Plane, edge: Edge) =>
  plane.shapes.filter(
    (s) =>
      !s.container &&
      s !== edge.source &&
      s !== edge.target &&
      !(s.expanded && ((edge.source && contains(s.box, edge.source.box)) || (edge.target && contains(s.box, edge.target.box)))),
  );

const straight = (pts: Pt[]) =>
  pts.every((p, i) => i === 0 || Math.abs(p.x - pts[i - 1].x) < 0.5 || Math.abs(p.y - pts[i - 1].y) < 0.5);

function shifted(pts: Pt[], i: number, d: number): Pt[] {
  const horizontal = Math.abs(pts[i].y - pts[i + 1].y) < 0.5;
  return pts.map((p, k) => (k === i || k === i + 1 ? (horizontal ? { x: p.x, y: p.y + d } : { x: p.x + d, y: p.y }) : p));
}

function clear(plane: Plane, edge: Edge): void {
  const blocks = blockers(plane, edge);
  const others = plane.edges.filter((e) => e !== edge);
  const crossed = (pts: Pt[]) => others.reduce((sum, e) => sum + crossings(pts, e.pts), 0);
  const hits = (pts: Pt[]) => blocks.filter((s) => routeHits(pts, s.box)).length;
  const runsOn = (pts: Pt[]) => others.filter((e) => routesOverlap(pts, e.pts)).length;
  const labels = [...plane.labels].filter(([id]) => id !== edge.id).map(([, box]) => box);
  const better = (pts: Pt[]) =>
    straight(pts) &&
    hits(pts) < hits(edge.pts) &&
    runsOn(pts) <= runsOn(edge.pts) &&
    !labels.some((box) => routeHits(pts, box));
  // Inner segments only: the first and last one keep the flow docked where it is. A shape on the
  // line is worse than a crossing, so the shift with the fewest crossings wins, the nearest on a tie.
  for (let i = 1; i + 2 < edge.pts.length; i++) {
    if (!blocks.some((s) => routeHits([edge.pts[i], edge.pts[i + 1]], s.box))) continue;
    const routes = SHIFTS.map((d) => shifted(edge.pts, i, d)).filter(better);
    if (routes.length === 0) continue;
    edge.pts = routes.reduce((best, pts) => (crossed(pts) < crossed(best) ? pts : best));
    plane.movedEdges.add(edge);
  }
}

export function clearGrazingEdges(plane: Plane): void {
  for (const edge of plane.edges) {
    if (blockers(plane, edge).some((s) => routeHits(edge.pts, s.box))) clear(plane, edge);
  }
}
