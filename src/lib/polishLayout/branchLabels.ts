import { contains, inflate, overlaps, type Box, type Pt } from './geometry';
import { labelSizes, type LabelSize } from './labelText';
import { besideSegment, isBranch, isFree } from './labels';
import { drawnLabel, placeLabel, type El, type Edge, type Plane } from './model';

// The name of a gateway branch ("Yes", "No") belongs where the branch starts: beside the first
// stretch of line that is its own, a few pixels from where it leaves, and clear of lane and pool
// borders, shapes, lines and other labels. bpmn-auto-layout puts it in the middle of the longest
// segment instead, up to 350 px away, sometimes on a lane line or next to a sibling branch.

const ALONG = [4, 14, 24];
const STEP = 10;
const SIDE = 5;
const BORDER = 8;

const TRACK = 15;

// Two segments side by side, less than 15 px apart: a reader cannot tell which name belongs to which.
function alongside(a1: Pt, a2: Pt, b1: Pt, b2: Pt): boolean {
  const vertical = (p: Pt, q: Pt) => Math.abs(p.x - q.x) < 0.5;
  const horizontal = (p: Pt, q: Pt) => Math.abs(p.y - q.y) < 0.5;
  const [axis, cross] = vertical(a1, a2) && vertical(b1, b2) ? (['y', 'x'] as const) : (['x', 'y'] as const);
  if (axis === 'x' && !(horizontal(a1, a2) && horizontal(b1, b2))) return false;
  const shared = Math.min(Math.max(a1[axis], a2[axis]), Math.max(b1[axis], b2[axis])) - Math.max(Math.min(a1[axis], a2[axis]), Math.min(b1[axis], b2[axis]));
  return Math.abs(a1[cross] - b1[cross]) < TRACK && shared > 1;
}

// The first segment of a branch that no sibling branch runs along (or right beside): where a reader
// sees it split.
export function branchSegment(plane: Plane, edge: Edge): [Pt, Pt] {
  const siblings = plane.edges.filter((e) => e !== edge && e.source === edge.source);
  for (let i = 1; i < edge.pts.length; i++) {
    const [a, b] = [edge.pts[i - 1], edge.pts[i]];
    if (!siblings.some((s) => s.pts.some((q, j) => j > 0 && alongside(a, b, s.pts[j - 1], q)))) return [a, b];
  }
  return [edge.pts[0], edge.pts[1]];
}

// Beside the segment, ALONG px from its start: above then below a horizontal one, right then left
// of a vertical one. A default flow starts with its slash marker (6–10 px along, 6 px to each side),
// so its name starts past it.
function nearStart(a: Pt, b: Pt, size: LabelSize, skip: number): Box[] {
  return besideAt(a, b, size, ALONG.slice(skip));
}

// Further along the line, every 10 px, nearest to the start first: when nothing next to its start
// is free (a sibling 18 px beside it, the gateway's own label), the name still sits close by
// instead of in the middle of the next segment.
function furtherAlong(pts: Pt[], from: number, size: LabelSize): Box[] {
  return pts.slice(from + 1).flatMap((b, i) => {
    const a = pts[from + i];
    const offsets: number[] = [];
    for (let o = ALONG[0]; o + STEP <= Math.hypot(b.x - a.x, b.y - a.y); o += STEP) offsets.push(o);
    return besideAt(a, b, size, offsets);
  });
}

function besideAt(a: Pt, b: Pt, { width, height }: LabelSize, offsets: number[]): Box[] {
  if (Math.abs(a.x - b.x) < 0.5) {
    const y = (o: number) => (b.y > a.y ? a.y + o : a.y - o - height);
    return offsets.flatMap((o) => [
      { x: a.x + SIDE, y: y(o), width, height },
      { x: a.x - SIDE - width, y: y(o), width, height },
    ]);
  }
  const x = (o: number) => (b.x > a.x ? a.x + o : a.x - o - width);
  return offsets.flatMap((o) => [
    { x: x(o), y: a.y - SIDE - height, width, height },
    { x: x(o), y: a.y + SIDE, width, height },
  ]);
}

// Not on, or within 8 px of, a lane or pool border.
function offBorders(plane: Plane, rect: Box): boolean {
  const band = inflate(rect, BORDER);
  return !plane.shapes.some(
    (s) => (s.el.$type === 'bpmn:Lane' || s.el.$type === 'bpmn:Participant') && overlaps(band, s.box) && !contains(s.box, band),
  );
}

function place(plane: Plane, edge: Edge, before: Box | undefined): void {
  const [a, b] = branchSegment(plane, edge);
  const marker = a === edge.pts[0] && (edge.source?.el.default as El | undefined) === edge.el ? 1 : 0;
  const sizes = labelSizes(edge.name);
  const near = sizes.flatMap((size) => nearStart(a, b, size, marker));
  const start = edge.pts.findIndex((p) => p === a);
  const further = sizes.flatMap((size) => furtherAlong(edge.pts, start, size));
  const along = edge.pts.slice(start + 1).flatMap((p, i) => besideSegment(edge.pts[start + i], p, edge.name));
  const clear = (rect: Box) => offBorders(plane, rect) && isFree(plane, rect, edge.id);
  const spot = near.find(clear) ?? further.find(clear) ?? along.find(clear) ?? along.find((rect) => isFree(plane, rect, edge.id));
  if (spot) placeLabel(plane, edge.id, edge.pe, spot);
  else if (before) plane.labels.set(edge.id, before);
}

// Runs after placeEdgeLabels took the branch names off the plane and the labels of events and
// gateways found their spots, so those never depend on where a branch name was before.
export function placeBranchLabels(plane: Plane): void {
  for (const edge of plane.edges.filter(isBranch)) {
    const bounds = ((plane.movedLabels.get(edge.pe) ?? (edge.pe.label as El | undefined)?.bounds) as Box | undefined);
    place(plane, edge, bounds && drawnLabel(bounds, edge.name));
  }
}
