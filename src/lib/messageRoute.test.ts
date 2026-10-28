import { describe, expect, it } from 'vitest';
import { bottom, routeMessageFlow, type Box, type Pt } from './messageRoute';

const box = (x: number, y: number, width: number, height: number): Box => ({ x, y, width, height });

const crosses = (route: Pt[], b: Box) =>
  route.some((p, i) => {
    if (i === 0) return false;
    const a = route[i - 1];
    return (
      Math.max(a.x, p.x) > b.x && Math.min(a.x, p.x) < b.x + b.width && Math.max(a.y, p.y) > b.y && Math.min(a.y, p.y) < bottom(b)
    );
  });

const orthogonal = (route: Pt[]) => route.every((p, i) => i === 0 || p.x === route[i - 1].x || p.y === route[i - 1].y);

describe('routeMessageFlow', () => {
  const s = box(100, 100, 100, 80);
  const t = box(100, 400, 100, 80);

  it('goes straight when the ends line up', () => {
    expect(routeMessageFlow(s, t, {}, [], [290])).toEqual([
      { x: 150, y: 180 },
      { x: 150, y: 400 },
    ]);
  });

  it('jogs once inside the gap between the pools, docking a wide start towards the end', () => {
    const route = routeMessageFlow(s, box(400, 400, 36, 36), {}, [], [290]);
    expect(route).toEqual([
      { x: 175, y: 180 },
      { x: 175, y: 290 },
      { x: 418, y: 290 },
      { x: 418, y: 400 },
    ]);
  });

  it('leaves the top of the start when the way down is blocked, and goes round the block', () => {
    const blocker = box(60, 190, 180, 40);
    const route = routeMessageFlow(s, t, {}, [blocker], [290]);
    expect(route).not.toBeNull();
    if (!route) return;
    expect(route[0].y).toBe(s.y);
    expect(orthogonal(route)).toBe(true);
    expect(crosses(route, blocker)).toBe(false);
    expect(crosses(route, s) || crosses(route, t)).toBe(false);
    expect(route[route.length - 1].y).toBe(t.y);
  });
});
