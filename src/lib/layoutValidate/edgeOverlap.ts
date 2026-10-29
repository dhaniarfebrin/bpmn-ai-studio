type Pt = { x: number; y: number };
type Edge = { elId: string; target?: string; waypoints: Pt[]; plane: number };

const TOLERANCE = 0.5;
const MIN_SHARED = 1;

// Length of the stretch two axis-parallel segments share on one line (0 when they only touch or differ).
function sharedLength(a1: Pt, a2: Pt, b1: Pt, b2: Pt): number {
  for (const [along, across] of [['x', 'y'], ['y', 'x']] as const) {
    const flat = (p: Pt, q: Pt) => Math.abs(p[across] - q[across]) <= TOLERANCE;
    if (!flat(a1, a2) || !flat(b1, b2) || Math.abs(a1[across] - b1[across]) > TOLERANCE) continue;
    const low = Math.max(Math.min(a1[along], a2[along]), Math.min(b1[along], b2[along]));
    const high = Math.min(Math.max(a1[along], a2[along]), Math.max(b1[along], b2[along]));
    return Math.max(0, high - low);
  }
  return 0;
}

// Pairs of flows that run on the same stretch of a line, so they read as one. Flows into one
// target are left out: their arrowheads meet there and merging is how a join is drawn.
export function overlappingEdges(edges: Edge[]): [string, string][] {
  const pairs: [string, string][] = [];
  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      const a = edges[i];
      const b = edges[j];
      if (a.plane !== b.plane || (a.target !== undefined && a.target === b.target)) continue;
      const hit = a.waypoints.slice(1).some((p, s) =>
        b.waypoints.slice(1).some((q, t) => sharedLength(a.waypoints[s], p, b.waypoints[t], q) > MIN_SHARED),
      );
      if (hit) pairs.push([a.elId, b.elId]);
    }
  }
  return pairs;
}
