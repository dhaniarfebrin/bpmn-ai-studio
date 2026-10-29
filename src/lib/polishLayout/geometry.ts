import { segmentHitsRect } from '../layoutValidate';
import { bottom, type Box, type Pt } from '../messageRoute';

export type { Box, Pt };
export { bottom };

export const right = (b: Box) => b.x + b.width;
export const midX = (b: Box) => b.x + b.width / 2;
export const midY = (b: Box) => b.y + b.height / 2;

export const inflate = (b: Box, d: number): Box => ({
  x: b.x - d,
  y: b.y - d,
  width: b.width + 2 * d,
  height: b.height + 2 * d,
});

// Positive-area overlap: boxes that only touch do not overlap.
export const overlaps = (a: Box, b: Box) =>
  a.x < right(b) && b.x < right(a) && a.y < bottom(b) && b.y < bottom(a);

export const contains = (outer: Box, inner: Box) =>
  outer.x <= inner.x && outer.y <= inner.y && right(outer) >= right(inner) && bottom(outer) >= bottom(inner);

export const routeHits = (route: Pt[], box: Box) =>
  route.some((p, i) => i > 0 && segmentHitsRect(route[i - 1], p, box));

const LANE = 3;
const horizontal = (a: Pt, b: Pt) => Math.abs(a.y - b.y) < 0.5;
const vertical = (a: Pt, b: Pt) => Math.abs(a.x - b.x) < 0.5;
const span = (a: number, b: number): [number, number] => (a < b ? [a, b] : [b, a]);

// Two segments that run side by side over more than a pixel read as one line.
function segmentsOverlap(a1: Pt, a2: Pt, b1: Pt, b2: Pt): boolean {
  const along = (axis: 'x' | 'y', cross: 'x' | 'y') => {
    const [a0, a3] = span(a1[axis], a2[axis]);
    const [b0, b3] = span(b1[axis], b2[axis]);
    return Math.abs(a1[cross] - b1[cross]) < LANE && Math.min(a3, b3) - Math.max(a0, b0) > 1;
  };
  if (horizontal(a1, a2) && horizontal(b1, b2)) return along('x', 'y');
  if (vertical(a1, a2) && vertical(b1, b2)) return along('y', 'x');
  return false;
}

type Seg = [Pt, Pt];
const segments = (route: Pt[]): Seg[] => route.slice(1).map((p, i): Seg => [route[i], p]);

export const routesOverlap = (a: Pt[], b: Pt[]) =>
  segments(a).some(([a1, a2]) => segments(b).some(([b1, b2]) => segmentsOverlap(a1, a2, b1, b2)));

// Perpendicular crossings strictly inside both segments; touching ends do not count.
export function crossings(a: Pt[], b: Pt[]): number {
  let count = 0;
  for (const [a1, a2] of segments(a)) {
    for (const [b1, b2] of segments(b)) {
      const [h, v] = horizontal(a1, a2) ? [[a1, a2], [b1, b2]] : [[b1, b2], [a1, a2]];
      if (!horizontal(h[0], h[1]) || !vertical(v[0], v[1])) continue;
      const [hx0, hx1] = span(h[0].x, h[1].x);
      const [vy0, vy1] = span(v[0].y, v[1].y);
      if (v[0].x > hx0 + 1 && v[0].x < hx1 - 1 && h[0].y > vy0 + 1 && h[0].y < vy1 - 1) count += 1;
    }
  }
  return count;
}

export const lengthOf = (route: Pt[]) =>
  route.reduce((sum, p, i) => (i === 0 ? 0 : sum + Math.abs(p.x - route[i - 1].x) + Math.abs(p.y - route[i - 1].y)), 0);

export const bendsOf = (route: Pt[]) =>
  route.filter((p, i) => i > 0 && i < route.length - 1 && !(horizontal(route[i - 1], p) && horizontal(p, route[i + 1])) && !(vertical(route[i - 1], p) && vertical(p, route[i + 1]))).length;
