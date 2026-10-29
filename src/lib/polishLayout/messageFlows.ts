import { detour, stepCost, type Avoid } from '../messageRoute';
import { bendsOf, bottom, contains, inflate, lengthOf, midX, overlaps, right, routeHits, type Box, type Pt } from './geometry';
import { besideSegment, isFree } from './labels';
import { placeLabel, type Edge, type Plane, type Shape } from './model';

// Message flows as the library (or the pool restacking) leaves them can run through a pool that is
// neither their source's nor their target's, on top of a sequence flow or another message flow,
// right beside one, along a pool or lane border, or across a flow near one of its ends. Only such a
// flow gets a new route: the cheapest orthogonal one that clears every shape and every other pool,
// out of its pool, along the gap between pools (or round the side of the pools in between), and
// in, at least 20 px from every other flow. Its name then sits beside the new route, clear of lines
// and of pool and lane borders; when no spot is free, the flow keeps its old route. A name that sits
// on a line or a border, or that the library left out, moves the same way.

const BEND = 40;
// Distance kept from shapes that are not an end (the router adds 4 px to every block).
const CLEAR = 20;
const MARGIN = 30;
const LANE_STEP = 20;
const CHANNEL = 14;

const isPool = (s: Shape) => s.el.$type === 'bpmn:Participant';
const hasProcess = (s: Shape) => !!s.el.processRef;

// A black-box pool is widened later (fitBlackBoxPools) to the width of the pools with a process;
// its ends are chosen on that final box already.
function bandOf(pool: Shape, pools: Shape[]): Box {
  const full = pools.filter(hasProcess);
  if (hasProcess(pool) || full.length === 0) return pool.box;
  const x = Math.min(pool.box.x, ...full.map((p) => p.box.x));
  const r = Math.max(right(pool.box), ...full.map((p) => right(p.box)));
  return { ...pool.box, x, width: r - x };
}

// Where a flow may dock on the top or bottom of an end: the middle of an event or gateway; along a
// task or pool, first towards the other end (pool) or the middle (task), then every 20 px aside.
function docks(shape: Shape, box: Box, toward: number, hint: number | undefined): number[] {
  if (!isPool(shape) && box.width < 80) return [midX(box)];
  const inset = Math.min(20, box.width / 4);
  const clamp = (x: number) => Math.min(right(box) - inset, Math.max(box.x + inset, x));
  const first = clamp(isPool(shape) ? toward : midX(box));
  const xs = [first, ...(hint !== undefined && hint > box.x && hint < right(box) ? [hint] : []), clamp(midX(box))];
  for (let k = 1; k <= 8; k++) xs.push(clamp(first - k * LANE_STEP), clamp(first + k * LANE_STEP));
  return [...new Set(xs.map(Math.round))];
}

// Cost of a route the same way the router counts it; Infinity when it hits a block or a pool in the
// way, or runs on or beside another flow.
function routeCost(pts: Pt[], blocks: Box[], avoid: Avoid): number {
  if (blocks.some((b) => routeHits(pts, b))) return Infinity;
  const end = pts[pts.length - 1];
  let cost = lengthOf(pts) + bendsOf(pts) * BEND;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    if (Math.abs(a.x - b.x) > 0.5 && Math.abs(a.y - b.y) > 0.5) return Infinity;
    cost += stepCost(a, b, avoid, i === pts.length - 1 ? end : undefined);
  }
  return cost;
}

const crossesBorder = (rect: Box, boxes: Box[]) => boxes.some((b) => overlaps(rect, b) && !contains(b, rect));

// Beside the segments of the route, in the gaps between pools first.
function labelSpot(plane: Plane, edge: Edge, containers: Box[], pools: Box[]): Box | undefined {
  const spots = edge.pts
    .slice(1)
    .flatMap((p, i) => besideSegment(edge.pts[i], p, edge.name))
    .filter((rect) => !crossesBorder(rect, containers) && isFree(plane, rect, edge.id));
  return spots.find((rect) => !pools.some((b) => overlaps(rect, b))) ?? spots[0];
}

function route(plane: Plane, edge: Edge, pools: Shape[], others: Edge[]): Pt[] | null {
  const { source: s, target: t } = edge;
  if (!s || !t) return null;
  const poolOf = (shape: Shape) =>
    isPool(shape) ? shape : pools.filter((p) => contains(p.box, shape.box)).sort((a, b) => a.box.height - b.box.height)[0];
  const [sp, tp] = [poolOf(s), poolOf(t)];
  if (!sp || !tp || sp === tp) return null;
  const sb = isPool(s) ? bandOf(s, pools) : s.box;
  const tb = isPool(t) ? bandOf(t, pools) : t.box;
  const bands = pools.map((p) => bandOf(p, pools)).sort((a, b) => a.y - b.y);
  const gaps = bands.slice(1).map((b, i) => (bottom(bands[i]) + b.y) / 2);
  const channels = bands.slice(1).flatMap((b, i) => {
    const [top, low] = [bottom(bands[i]), b.y];
    const mid = (top + low) / 2;
    return [1, -1, 2, -2].map((k) => mid + k * CHANNEL).filter((y) => y > top + 20 && y < low - 20);
  });
  const left = Math.min(...bands.map((b) => b.x));
  const far = Math.max(...bands.map(right));
  const margins = [0, 1, 2, 3].flatMap((k) => [left - MARGIN - k * LANE_STEP, far + MARGIN + k * LANE_STEP]);
  const containers = plane.shapes.filter((c) => c.container && c.el.$type !== 'bpmn:Group');
  const rails = containers.flatMap((c): [Pt, Pt][] => {
    const b = isPool(c) ? bandOf(c, pools) : c.box;
    const [tl, tr, bl, br] = [{ x: b.x, y: b.y }, { x: right(b), y: b.y }, { x: b.x, y: bottom(b) }, { x: right(b), y: bottom(b) }];
    return [[tl, tr], [bl, br], [tl, bl], [tr, br]];
  });
  // Rows just outside each end, so a flow can turn between an end and a lane border near it.
  const stubs = [sb, tb].flatMap((b) => [25, 40].flatMap((d) => [b.y - d, bottom(b) + d]));
  const avoid: Avoid = { routes: others.map((e) => e.pts), rails, xs: margins, ys: [...channels, ...stubs] };
  const skip = (shape: Shape) =>
    shape === s || shape === t || (shape.expanded && (contains(shape.box, s.box) || contains(shape.box, t.box)));
  const shapes = plane.shapes.filter((x) => !x.container && !skip(x)).map((x) => x.box);
  // Pools in the way are passed round the outside of all pools, as wide as they may become.
  const inWay = pools.filter((p) => p !== sp && p !== tp);
  const foreign = inWay.map((p) => ({ ...p.box, x: left, width: far - left }));
  const old = edge.pts;
  // A route 13 px or more from every other flow keeps its place; a new one keeps 20 px from every
  // other flow, and from every other shape when it can.
  if (routeCost(old, [...shapes, ...inWay.map((p) => bandOf(p, pools))], { ...avoid, apart: 13 }) < Infinity) return null;
  const sxs = docks(s, sb, midX(tb), isPool(s) ? undefined : old[0].x);
  const txs = docks(t, tb, midX(sb), isPool(t) ? undefined : old[old.length - 1].x);
  const blocks = [...shapes, ...foreign];
  const cost = (pts: Pt[] | null) => (pts ? routeCost(pts, blocks, avoid) : Infinity);
  // Wide clearance unless a route closer to the shapes crosses fewer flows or is much shorter.
  const [wide, close] = [CLEAR - 4, 6].map((d) => detour(sxs, txs, sb, tb, [...shapes.map((b) => inflate(b, d)), ...foreign], gaps, false, avoid));
  const found =
    (cost(close) < cost(wide) ? close : wide) ??
    detour(sxs, txs, sb, tb, blocks, gaps, false, avoid) ??
    detour(sxs, txs, sb, tb, blocks, gaps, true, avoid);
  return cost(found) < Infinity ? found : null;
}

export function routeMessageFlows(plane: Plane): void {
  const pools = plane.shapes.filter(isPool);
  const flows = plane.edges.filter((e) => e.el.$type === 'bpmn:MessageFlow');
  if (pools.length < 2 || flows.length === 0) return;
  const containers = plane.shapes.filter((c) => c.container && c.el.$type !== 'bpmn:Group').map((c) => (isPool(c) ? bandOf(c, pools) : c.box));
  const poolBoxes = pools.map((p) => bandOf(p, pools));
  const done = new Set<Edge>();
  // Each flow keeps clear of every other flow except the message flows still to come, so a second
  // run over the result finds the same routes.
  for (const edge of flows) {
    const others = plane.edges.filter((e) => e !== edge && (e.el.$type !== 'bpmn:MessageFlow' || done.has(e)));
    done.add(edge);
    const next = route(plane, edge, pools, others);
    const room = plane.labels.get(edge.id);
    const old = edge.pts;
    if (next) edge.pts = next;
    const needsSpot = !!edge.name && (!!next || !room || crossesBorder(room, containers) || !isFree(plane, room, edge.id));
    const spot = needsSpot ? labelSpot(plane, edge, containers, poolBoxes) : undefined;
    if (needsSpot && !spot) {
      edge.pts = old;
      continue;
    }
    if (next) plane.movedEdges.add(edge);
    if (spot) placeLabel(plane, edge.id, edge.pe, spot);
  }
}
