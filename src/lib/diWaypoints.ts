import type { Bounds } from './coordSystem';

export type Point = { x: number; y: number };

const LOOP_OFFSET = 20;

// Orthogonal route between two shapes, edge to edge. The BPMN DI schema wants two or more
// waypoints per edge; the canvas replaces this route with the bpmn-js one when it renders.
export function edgeWaypoints(sb: Bounds, tb: Bounds): Point[] {
  const route = rawRoute(sb, tb);
  return route.map(p => ({ x: Math.round(p.x), y: Math.round(p.y) }));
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
