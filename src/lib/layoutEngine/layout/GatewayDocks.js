// Fork addition (BPMN AI Studio, F2): gateway exits and entries.
//
// Upstream leaves (and enters) a gateway by one vertex for every flow on the same side, so the
// branches of a split share a stretch of line and look merged, and the same for the flows into a
// merge; a flow into a gateway can also arrive on the vertex a branch leaves by. Here every
// forward flow of a split or merge gateway gets its own dock: a flow to (from) the same row uses
// the right (left) vertex, the others the top or bottom vertex by where the other end lies. When
// several want the same top or bottom vertex, the nearest flow out takes the right vertex and the
// nearest flow in the left one if free, the farthest keeps the vertex, and the next one docks
// beside it on the slanted edge, so the routes nest without crossing. The router tries simple
// orthogonal routes between those docks first and falls back to its own search when none is clear.

import { is } from '../di/DiUtil.js';
import { ROUTING_MARGIN } from './Constants.js';
import { point, toSegments, collinearOverlap } from './LayoutUtil.js';

// How far beside a vertex a flow docks when no vertex is free for it: more than 12 px from the
// flow on the vertex, so the two do not read as one double line (layoutQuality `doubleTracks`).
const BESIDE = 18;

const counts = new WeakMap();
const assignments = new WeakMap();

// The scope's flows out of and into each node. Upstream reads `element.outgoing` / `incoming`
// instead, which are empty when the XML has no <bpmn:outgoing>/<bpmn:incoming> references (the
// app's XML has them since F5; XML from elsewhere may not).
function flowCounts(policy) {
  let entry = counts.get(policy);

  if (!entry) {
    entry = { outgoing: new Map(), incoming: new Map() };

    for (const flow of policy.graphEdges || []) {
      entry.outgoing.set(flow.sourceRef, [ ...(entry.outgoing.get(flow.sourceRef) || []), flow ]);
      entry.incoming.set(flow.targetRef, [ ...(entry.incoming.get(flow.targetRef) || []), flow ]);
    }

    counts.set(policy, entry);
  }

  return entry;
}

const DIRECTION = {
  L: point(-1, 0),
  R: point(1, 0),
  T: point(0, -1),
  B: point(0, 1)
};

const centerY = rect => rect.y + rect.height / 2;
const centerX = rect => rect.x + rect.width / 2;

// The point of `side` on the outline of `rect` (a vertex for a gateway, a side middle otherwise).
// `off` slides a top or bottom dock of a gateway along its slanted edge, by that much in x.
function dock(rect, side, off = 0) {
  const dy = Math.round(rect.height / 2 * (1 - Math.abs(off) / (rect.width / 2)));

  return {
    L: point(rect.x, centerY(rect)),
    R: point(rect.x + rect.width, centerY(rect)),
    T: point(centerX(rect) + off, centerY(rect) - dy),
    B: point(centerX(rect) + off, centerY(rect) + dy)
  }[side];
}

function isForward(flow, rects, policy) {
  const source = rects.get(flow.sourceRef);
  const target = rects.get(flow.targetRef);

  return !!source && !!target && !policy.backEdges?.has(flow) &&
    target.x >= source.x + source.width;
}

// Gateway -> Map(flow -> { side, off }) for the forward flows of a split or merge gateway.
function assign(gateway, rects, policy) {
  const { outgoing, incoming } = flowCounts(policy);
  const outs = outgoing.get(gateway) || [];
  const ins = incoming.get(gateway) || [];
  const sides = new Map();

  if (outs.length < 2 && ins.length < 2) {
    return sides;
  }

  const rect = rects.get(gateway);
  const all = [ ...outs.map(flow => [ flow, true ]), ...ins.map(flow => [ flow, false ]) ]
    .filter(([ flow ]) => rects.has(flow.sourceRef) && rects.has(flow.targetRef));
  const ends = all
    .filter(([ flow ]) => isForward(flow, rects, policy))
    .map(([ flow, out ]) => {
      const dy = centerY(rects.get(out ? flow.targetRef : flow.sourceRef)) - centerY(rect);

      return { flow, out, dy, side: dy === 0 ? (out ? 'R' : 'L') : dy < 0 ? 'T' : 'B' };
    });

  // The vertices upstream gives the other flows stay theirs: a loop back leaves and enters by
  // the bottom, any other flow backwards leaves by the left and enters by the right.
  const taken = all
    .filter(([ flow ]) => !isForward(flow, rects, policy))
    .map(([ flow, out ]) => ({
      fixed: true,
      out,
      dy: Infinity,
      side: policy.backEdges?.has(flow) ? 'B' : out ? 'L' : 'R'
    }));

  ends.push(...taken);

  // When two or more want the same top or bottom vertex, the nearest flow out takes the right
  // vertex and the nearest flow in the left one, if free; of the rest the farthest keeps the
  // vertex and the others dock beside it, towards their own side, so the routes nest without
  // crossing.
  for (const side of [ 'T', 'B' ]) {
    const group = ends.filter(end => end.side === side)
      .sort((a, b) => Math.abs(b.dy) - Math.abs(a.dy));

    if (group.length < 2) {
      continue;
    }

    for (const out of [ true, false ]) {
      const nearest = group.filter(end => end.out === out && !end.fixed).at(-1);
      const free = out ? 'R' : 'L';

      if (nearest && !ends.some(other => other.side === free)) {
        nearest.side = free;
        group.splice(group.indexOf(nearest), 1);
      }
    }

    for (const out of [ true, false ]) {
      // One dock fits beside the vertex; any further flow keeps the vertex (the router then finds
      // its route the upstream way).
      const [ beside ] = group.slice(1).filter(end => end.out === out && !end.fixed);

      if (beside) {
        beside.off = (out ? 1 : -1) * BESIDE;
      }
    }
  }

  for (const end of ends.filter(end => !end.fixed)) {
    sides.set(end.flow, { side: end.side, off: end.off || 0 });
  }

  return sides;
}

function sideOf(element, flow, rects, policy) {
  if (!is(element, 'bpmn:Gateway')) {
    return undefined;
  }

  let byGateway = assignments.get(policy);

  if (!byGateway) {
    byGateway = new Map();
    assignments.set(policy, byGateway);
  }

  if (!byGateway.has(element)) {
    byGateway.set(element, assign(element, rects, policy));
  }

  return byGateway.get(element).get(flow);
}

// An orthogonal route from `a`, leaving in direction `da`, to `b`, arriving in direction `db`,
// with at most two bends and legs of at least ROUTING_MARGIN; null when there is none. A Z turns
// in the gap next to the gateway end (`nearStart`: next to `a`), not halfway: halfway between two
// columns (rows) is the centre of the column (row) between them, where other flows run.
function orthogonal(a, da, b, db, nearStart) {
  const dx = Math.sign(b.x - a.x);
  const dy = Math.sign(b.y - a.y);
  const far = (p, q) => Math.abs(p.x - q.x) + Math.abs(p.y - q.y) >= ROUTING_MARGIN;

  if ((da.y === 0) === (db.y === 0)) {
    const [ along, d ] = da.y === 0 ? [ 'x', dx ] : [ 'y', dy ];
    const across = along === 'x' ? 'y' : 'x';

    if (da[along] !== d || db[along] !== d) {
      return null;
    }

    if (a[across] === b[across]) {
      return [ a, b ];
    }

    const at = turn => along === 'x'
      ? [ a, point(turn, a.y), point(turn, b.y), b ]
      : [ a, point(a.x, turn), point(b.x, turn), b ];
    const turns = [
      nearStart ? a[along] + d * 2 * ROUTING_MARGIN : b[along] - d * 2 * ROUTING_MARGIN,
      Math.round((a[along] + b[along]) / 2)
    ];

    return turns.map(at).find(route => {
      return far(a, route[1]) && far(route[2], b) && Math.sign(route[1][along] - a[along]) === d &&
        Math.sign(b[along] - route[2][along]) === d;
    }) || null;
  }

  const corner = da.x === 0 ? point(a.x, b.y) : point(b.x, a.y);
  const first = da.x === 0 ? da.y === dy : da.x === dx;
  const last = db.x === 0 ? db.y === dy : db.x === dx;

  return first && last && far(a, corner) && far(corner, b) ? [ a, corner, b ] : null;
}

// Candidate routes for a forward flow with a gateway end that has its own side, fewest bends
// first; empty when the flow is not one of those.
export function gatewayRoutes(flow, source, target, shapes, policy) {
  if (is(flow.sourceRef, 'bpmn:BoundaryEvent')) {
    return [];
  }

  const rects = rectsOf(shapes);

  if (!isForward(flow, rects, policy)) {
    return [];
  }

  const exit = sideOf(flow.sourceRef, flow, rects, policy);
  const entry = sideOf(flow.targetRef, flow, rects, policy);

  if (!exit && !entry) {
    return [];
  }

  // Like upstream, a flow leaves any other node by its right side and enters it by its left side
  // or, from another row, by the side facing the source.
  const free = side => ({ side, off: 0 });
  const from = exit || free('R');
  const entries = entry ? [ entry ] : centerY(source) === centerY(target)
    ? [ free('L') ]
    : [ free('L'), free(centerY(source) < centerY(target) ? 'T' : 'B') ];
  const arriving = { L: DIRECTION.R, R: DIRECTION.L, T: DIRECTION.B, B: DIRECTION.T };

  return entries
    .map(to => orthogonal(
      dock(source, from.side, from.off),
      DIRECTION[from.side],
      dock(target, to.side, to.off),
      arriving[to.side],
      !entry
    ))
    .filter(Boolean)
    .sort((a, b) => a.length - b.length);
}

const rectCache = new WeakMap();

function rectsOf(shapes) {
  let rects = rectCache.get(shapes);

  if (!rects) {
    rects = new Map(shapes.map(({ element, rect }) => [ element, rect ]));
    rectCache.set(shapes, rects);
  }

  return rects;
}

// True when the route of `flow` runs along a stretch of an already routed connection. Flows into
// the same task or event may join before it (as upstream lets them); flows of a gateway may not.
export function overlapsRouted(flow, route, routedConnections) {
  const others = routedConnections.filter(connection => {
    return connection.flow.targetRef !== flow.targetRef || is(flow.targetRef, 'bpmn:Gateway');
  });

  return toSegments(route).some(([ a, b ]) => others.some(connection => {
    return toSegments(connection.points).some(([ c, d ]) => collinearOverlap(a, b, c, d));
  }));
}

// True for a dock beside a gateway vertex (on the slanted edge of the diamond, inside its box),
// which the emitter must keep instead of moving it to the box outline.
export function besideVertex(p, rect) {
  const inside = p.x > rect.x && p.x < rect.x + rect.width && p.y > rect.y && p.y < rect.y + rect.height;
  const along = Math.abs(p.x - centerX(rect)) / (rect.width / 2) + Math.abs(p.y - centerY(rect)) / (rect.height / 2);

  return inside && p.x !== centerX(rect) && p.y !== centerY(rect) && Math.abs(along - 1) < 0.05;
}
