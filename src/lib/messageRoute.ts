export type Box = { x: number; y: number; width: number; height: number };
export type Pt = { x: number; y: number };

const CLEARANCE = 4;
const DETOUR = 12;
const BEND = 40;
const FAR = 80;
const OFF_GAP = 1.5;
const WINDOW = 200;
const MAX_GRID = 30000;
const GOAL = -1;
const APART = 20;
const RAIL = 6;
const CROSS = 60;
const NEAR_END = 15;
const TOUCH = 6;

export const bottom = (b: Box) => b.y + b.height;

// Segments are axis-aligned, so a segment is its own bounding box.
const hits = (a: Pt, b: Pt, r: Box) =>
  Math.max(a.x, b.x) >= r.x - CLEARANCE &&
  Math.min(a.x, b.x) <= r.x + r.width + CLEARANCE &&
  Math.max(a.y, b.y) >= r.y - CLEARANCE &&
  Math.min(a.y, b.y) <= bottom(r) + CLEARANCE;

// An end shape may be touched, never entered.
const cuts = (a: Pt, b: Pt, r: Box) =>
  Math.max(a.x, b.x) > r.x &&
  Math.min(a.x, b.x) < r.x + r.width &&
  Math.max(a.y, b.y) > r.y &&
  Math.min(a.y, b.y) < bottom(r);

// Candidate x positions on one end: the library's own dock first, then the other end's x for wide
// shapes, then centre and quarters. Narrow shapes (events, gateways) only dock at their centre
// or where the library did.
function docks(r: Box, hint: number | undefined, other: Box): number[] {
  const center = r.x + r.width / 2;
  const wide = r.width >= 80;
  const inset = Math.min(40, r.width / 4);
  const clamp = (x: number) => Math.min(r.x + r.width - inset, Math.max(r.x + inset, x));
  const xs = [
    hint !== undefined && hint >= r.x && hint <= r.x + r.width ? hint : undefined,
    wide ? clamp(other.x + other.width / 2) : undefined,
    center,
    ...(wide ? [r.x + r.width / 4, r.x + (r.width * 3) / 4] : []),
  ];
  return [...new Set(xs.filter((x): x is number => x !== undefined))];
}

const dropCollinear = (pts: Pt[]) =>
  pts.filter(
    (p, i) =>
      i === 0 ||
      i === pts.length - 1 ||
      !((pts[i - 1].x === p.x && p.x === pts[i + 1].x) || (pts[i - 1].y === p.y && p.y === pts[i + 1].y)),
  );

const uniqueSorted = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);

// Centres of the free stretches between the given spans, plus a margin on both outer sides.
function freeCentres(spans: [number, number][]): number[] {
  const sorted = [...spans].sort((a, b) => a[0] - b[0]);
  const centres: number[] = [];
  let end = -Infinity;
  for (const [from, to] of sorted) {
    if (end > -Infinity && from - end >= 12) centres.push((end + from) / 2);
    end = Math.max(end, to);
  }
  return sorted.length > 0 ? [sorted[0][0] - 24, ...centres, end + 24] : centres;
}

// What else a route must keep clear of: other flows (never alongside one closer than APART, a
// crossing costs CROSS and never lies within NEAR_END of either end of that flow), container
// borders (never along one), and extra grid columns and rows to try.
export interface Avoid {
  routes: Pt[][];
  rails: [Pt, Pt][];
  xs: number[];
  ys: number[];
  apart?: number;
}

const flat = (a: Pt, b: Pt) => Math.abs(a.y - b.y) < 0.5;
const upright = (a: Pt, b: Pt) => Math.abs(a.x - b.x) < 0.5;
const between = (v: number, a: number, b: number) => v > Math.min(a, b) + 0.5 && v < Math.max(a, b) - 0.5;
const alongside = (a: Pt, b: Pt, c: Pt, d: Pt, gap: number) => {
  const [axis, across] = upright(a, b) ? (['y', 'x'] as const) : (['x', 'y'] as const);
  if (!(upright(a, b) ? upright(c, d) : flat(c, d))) return false;
  const low = Math.max(Math.min(a[axis], b[axis]), Math.min(c[axis], d[axis]));
  const high = Math.min(Math.max(a[axis], b[axis]), Math.max(c[axis], d[axis]));
  return Math.abs(a[across] - c[across]) < gap && high - low > 1;
};

// Whether q lies within d of the axis-aligned segment a-b, away from a (where the step starts).
const nearSegment = (q: Pt, a: Pt, b: Pt, d: number) => {
  const x = Math.min(Math.max(q.x, Math.min(a.x, b.x)), Math.max(a.x, b.x));
  const y = Math.min(Math.max(q.y, Math.min(a.y, b.y)), Math.max(a.y, b.y));
  return Math.hypot(q.x - x, q.y - y) < d && Math.hypot(q.x - a.x, q.y - a.y) >= d;
};

// Extra cost of the axis-aligned step a -> b among the flows to avoid; Infinity when it may not
// be taken. A crossing counts on the step that reaches it, not on the one that leaves it.
export function stepCost(a: Pt, b: Pt, avoid: Avoid | undefined, end?: Pt): number {
  if (!avoid || (a.x === b.x && a.y === b.y)) return 0;
  if (avoid.rails.some(([c, d]) => alongside(a, b, c, d, RAIL))) return Infinity;
  let cost = 0;
  for (const route of avoid.routes) {
    const ends = [route[0], route[route.length - 1], ...(end ? [end] : [])];
    // Never through the point where another flow starts or ends.
    if ([route[0], route[route.length - 1]].some((q) => nearSegment(q, a, b, TOUCH))) return Infinity;
    for (let i = 1; i < route.length; i++) {
      const [c, d] = [route[i - 1], route[i]];
      if (alongside(a, b, c, d, avoid.apart ?? APART)) return Infinity;
      const p = upright(a, b) ? { x: a.x, y: c.y } : { x: c.x, y: a.y };
      if (!(upright(a, b) ? flat(c, d) : upright(c, d))) continue;
      const onOther = upright(c, d) ? between(p.y, c.y, d.y) : between(p.x, c.x, d.x);
      const onStep = (p.x !== a.x || p.y !== a.y) && (upright(a, b) ? Math.abs(p.y - b.y) < 0.5 || between(p.y, a.y, b.y) : Math.abs(p.x - b.x) < 0.5 || between(p.x, a.x, b.x));
      if (!onOther || !onStep) continue;
      if (ends.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < NEAR_END)) return Infinity;
      cost += CROSS;
    }
  }
  return cost;
}

// Cheapest orthogonal route on a grid of dock columns and free columns and rows (`tight`: hugging
// the block edges instead, for crowded diagrams). Bends cost extra and so does leaving or entering
// an end on its far side, which a blocked near side can force. Never touches a block or enters an
// end shape. Gives up on a very large grid.
export function detour(
  sxs: number[],
  txs: number[],
  s: Box,
  t: Box,
  blocks: Box[],
  gaps: number[],
  tight: boolean,
  avoid?: Avoid,
): Pt[] | null {
  const down = t.y + t.height / 2 > s.y + s.height / 2;
  const travel = down ? 1 : -1;
  const outFaces = [
    { y: down ? bottom(s) : s.y, dir: travel, extra: 0 },
    { y: down ? s.y : bottom(s), dir: -travel, extra: FAR },
  ];
  const inFaces = [
    { y: down ? t.y : bottom(t), dir: travel, extra: 0 },
    { y: down ? bottom(t) : t.y, dir: -travel, extra: FAR },
  ];
  const blocked = (a: Pt, b: Pt) => blocks.some((r) => hits(a, b, r)) || [s, t].some((r) => cuts(a, b, r));
  // Extra cost of a step, Infinity when blocked.
  const extra = (a: Pt, b: Pt, end?: Pt) => (blocked(a, b) ? Infinity : stepCost(a, b, avoid, end));
  const lo = Math.min(s.y, t.y) - WINDOW;
  const hi = Math.max(bottom(s), bottom(t)) + WINDOW;
  const near = blocks.filter((r) => bottom(r) > lo && r.y < hi);
  const gapSet = new Set(gaps);
  const around = [...near, s, t];
  const xs = uniqueSorted([
    ...sxs,
    ...txs,
    ...(avoid?.xs ?? []),
    ...(tight
      ? near.flatMap((r) => [r.x - DETOUR, r.x + r.width + DETOUR])
      : freeCentres(near.map((r): [number, number] => [r.x - CLEARANCE, r.x + r.width + CLEARANCE]))),
  ]);
  const ys = uniqueSorted([
    ...gaps,
    ...(avoid?.ys ?? []),
    ...(tight
      ? around.flatMap((r) => [r.y - DETOUR, bottom(r) + DETOUR])
      : freeCentres(around.map((r): [number, number] => [r.y - CLEARANCE, bottom(r) + CLEARANCE]))),
  ]).filter((y) => y > lo && y < hi);
  if (xs.length * ys.length > MAX_GRID) return null;

  const state = (i: number, j: number, vertical: boolean) => (i * ys.length + j) * 2 + (vertical ? 1 : 0);
  const cost = new Map<number, number>();
  const from = new Map<number, number>();
  const heap: [number, number][] = [];
  const relax = (st: number, c: number, via: number) => {
    if (c >= (cost.get(st) ?? Infinity)) return;
    cost.set(st, c);
    from.set(st, via);
    heap.push([c, st]);
    for (let k = heap.length - 1; k > 0; ) {
      const up = (k - 1) >> 1;
      if (heap[up][0] <= heap[k][0]) break;
      [heap[up], heap[k]] = [heap[k], heap[up]];
      k = up;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      for (let k = 0; ; ) {
        const [l, r] = [2 * k + 1, 2 * k + 2];
        let m = k;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === k) break;
        [heap[m], heap[k]] = [heap[k], heap[m]];
        k = m;
      }
    }
    return top;
  };

  // A start is stored as a negative `from`: -1 - (column * 2 + face).
  sxs.forEach((sx, rank) => {
    const i = xs.indexOf(sx);
    outFaces.forEach((face, f) => {
      ys.forEach((y, j) => {
        const step = (y - face.y) * face.dir > 0 ? extra({ x: sx, y: face.y }, { x: sx, y }) : Infinity;
        if (step < Infinity) relax(state(i, j, true), Math.abs(y - face.y) + rank + face.extra + step, -1 - (i * 2 + f));
      });
    });
  });
  const done = new Set<number>();
  let goalY = 0;
  while (heap.length > 0) {
    const [here, cur] = pop();
    if (done.has(cur)) continue;
    done.add(cur);
    if (cur === GOAL) {
      const pts: Pt[] = [];
      for (let st = from.get(GOAL)!; ; ) {
        const node = st >> 1;
        pts.unshift({ x: xs[Math.floor(node / ys.length)], y: ys[node % ys.length] });
        const via = from.get(st)!;
        if (via >= 0) {
          st = via;
          continue;
        }
        const start = -1 - via;
        const first = { x: xs[start >> 1], y: outFaces[start & 1].y };
        return dropCollinear([first, ...pts, { x: pts[pts.length - 1].x, y: goalY }]);
      }
    }
    const vertical = (cur & 1) === 1;
    const node = cur >> 1;
    const [i, j] = [Math.floor(node / ys.length), node % ys.length];
    const p = { x: xs[i], y: ys[j] };
    if (txs.includes(p.x)) {
      for (const face of inFaces) {
        const goal = { x: p.x, y: face.y };
        const c = here + Math.abs(face.y - p.y) + (vertical ? 0 : BEND) + face.extra;
        if ((face.y - p.y) * face.dir > 0 && c + extra(p, goal, goal) < (cost.get(GOAL) ?? Infinity)) {
          goalY = face.y;
          relax(GOAL, c + extra(p, goal, goal), cur);
        }
      }
    }
    for (const [ni, nj, nv] of [[i - 1, j, false], [i + 1, j, false], [i, j - 1, true], [i, j + 1, true]] as const) {
      if (ni < 0 || nj < 0 || ni >= xs.length || nj >= ys.length) continue;
      const q = { x: xs[ni], y: ys[nj] };
      // Runs sideways cost more outside the gaps between pools, so those win ties.
      const length = Math.abs(q.x - p.x) * (gapSet.has(p.y) ? 1 : OFF_GAP) + Math.abs(q.y - p.y);
      const step = extra(p, q);
      if (step < Infinity) relax(state(ni, nj, nv), here + length + step + (nv === vertical ? 0 : BEND), cur);
    }
  }
  return null;
}

// Straight vertical line, else one horizontal jog inside a gap between pools, else the cheapest
// detour. `gaps` are the y of the middle of each gap between pools.
export function routeMessageFlow(
  s: Box,
  t: Box,
  hint: { s?: number; t?: number },
  blocks: Box[],
  gaps: number[],
): Pt[] | null {
  const down = t.y + t.height / 2 > s.y + s.height / 2;
  const sy = down ? bottom(s) : s.y;
  const ty = down ? t.y : bottom(t);
  const mid = (sy + ty) / 2;
  const channels = gaps
    .filter((y) => y > Math.min(sy, ty) && y < Math.max(sy, ty))
    .sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid));
  const sxs = docks(s, hint.s, t);
  const txs = docks(t, hint.t, s);
  const pairs = sxs.flatMap((sx) => txs.map((tx): [number, number] => [sx, tx]));
  const routes: Pt[][] = [];
  for (const [sx, tx] of pairs) if (sx === tx) routes.push([{ x: sx, y: sy }, { x: tx, y: ty }]);
  for (const [sx, tx] of pairs) {
    if (sx === tx) continue;
    for (const y of channels) routes.push([{ x: sx, y: sy }, { x: sx, y }, { x: tx, y }, { x: tx, y: ty }]);
  }
  const found = routes.find((route) => route.every((p, i) => i === 0 || !blocks.some((r) => hits(route[i - 1], p, r))));
  return found ?? detour(sxs, txs, s, t, blocks, gaps, false) ?? detour(sxs, txs, s, t, blocks, gaps, true);
}
