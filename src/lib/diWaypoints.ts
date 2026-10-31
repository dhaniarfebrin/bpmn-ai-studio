import type { Bounds } from './coordSystem';

export type Point = { x: number; y: number };

const LOOP_OFFSET = 20;

const DETOUR_GAP = 60;

// Orthogonal route between two shapes, edge to edge. The BPMN DI schema wants two or more
// waypoints per edge; the canvas replaces this route with the bpmn-js one when it renders.
// When the route would cross one of `obstacles` (shapes it must not pass through), it goes
// around them on the right instead.
export function edgeWaypoints(sb: Bounds, tb: Bounds, obstacles: Bounds[] = []): Point[] {
  let route = rawRoute(sb, tb);
  if (obstacles.some(o => crosses(route, o))) route = detour(sb, tb, obstacles);
  return route.map(p => ({ x: Math.round(p.x), y: Math.round(p.y) }));
}

// True when a segment of the route runs through the inside of the shape.
function crosses(route: Point[], o: Bounds): boolean {
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1];
    const b = route[i];
    const inX = Math.max(a.x, b.x) > o.x && Math.min(a.x, b.x) < o.x + o.width;
    const inY = Math.max(a.y, b.y) > o.y && Math.min(a.y, b.y) < o.y + o.height;
    if (inX && inY) return true;
  }
  return false;
}

function detour(sb: Bounds, tb: Bounds, obstacles: Bounds[]): Point[] {
  const outX = Math.max(...[sb, tb, ...obstacles].map(b => b.x + b.width)) + DETOUR_GAP;
  const scy = sb.y + sb.height / 2;
  const tcy = tb.y + tb.height / 2;
  return [
    { x: sb.x + sb.width, y: scy },
    { x: outX, y: scy },
    { x: outX, y: tcy },
    { x: tb.x + tb.width, y: tcy },
  ];
}

function rawRoute(sb: Bounds, tb: Bounds): Point[] {
  const scx = sb.x + sb.width / 2;
  const scy = sb.y + sb.height / 2;
  const tcx = tb.x + tb.width / 2;
  const tcy = tb.y + tb.height / 2;

  if (sb.x === tb.x && sb.y === tb.y && sb.width === tb.width && sb.height === tb.height) {
    const right = sb.x + sb.width;
    const top = sb.y - LOOP_OFFSET;
    return [
      { x: right, y: scy },
      { x: right + LOOP_OFFSET, y: scy },
      { x: right + LOOP_OFFSET, y: top },
      { x: scx, y: top },
      { x: scx, y: sb.y },
    ];
  }

  const sourceRight = sb.x + sb.width;
  const targetRight = tb.x + tb.width;
  if (tb.x >= sourceRight || targetRight <= sb.x) {
    const toRight = tb.x >= sourceRight;
    const start = { x: toRight ? sourceRight : sb.x, y: scy };
    const end = { x: toRight ? tb.x : targetRight, y: tcy };
    if (scy === tcy) return [start, end];
    const midX = (start.x + end.x) / 2;
    return [start, { x: midX, y: scy }, { x: midX, y: tcy }, end];
  }

  const down = tcy >= scy;
  const start = { x: scx, y: down ? sb.y + sb.height : sb.y };
  const end = { x: tcx, y: down ? tb.y : tb.y + tb.height };
  if (scx === tcx) return [start, end];
  const midY = (start.y + end.y) / 2;
  return [start, { x: scx, y: midY }, { x: tcx, y: midY }, end];
}
