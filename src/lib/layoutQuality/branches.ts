import type { LayoutQuality } from '../layoutQuality';
import { classifyBranches } from '../layoutEngine/layout/BranchIntent.js';
import { midX, midY, routeHits, type Pt } from '../polishLayout/geometry';
import { list, type El, type Plane, type Shape } from '../polishLayout/model';

// How far a forward flow may leave the vertical span of its two shapes before it counts as an
// excursion (twice the routing margin of the engine).
const EXCURSION = 40;
const LEVEL = 1;

const isFlow = (el: El) => el.$type === 'bpmn:SequenceFlow';

// Every sequence flow of the definitions, in document order, by source node; and the innermost lane
// of each flow node.
function readFlows(defs: El): { bySource: Map<El, El[]>; laneOf: Map<El, El> } {
  const bySource = new Map<El, El[]>();
  const laneOf = new Map<El, El>();
  const walk = (els: El[]) => {
    for (const el of els) {
      if (isFlow(el) && el.sourceRef) bySource.set(el.sourceRef as El, [...(bySource.get(el.sourceRef as El) ?? []), el]);
      walk(list(el, 'flowElements'));
    }
  };
  const visitLane = (lane: El) => {
    for (const node of list(lane, 'flowNodeRef')) laneOf.set(node, lane);
    for (const child of list(lane.childLaneSet as El | undefined, 'lanes')) visitLane(child);
  };
  for (const root of list(defs, 'rootElements')) {
    walk(list(root, 'flowElements'));
    for (const set of list(root, 'laneSets')) for (const lane of list(set, 'lanes')) visitLane(lane);
  }
  return { bySource, laneOf };
}

// Candidate routes between the middles of two shapes with at most two bends.
function directRoutes(a: Shape, b: Shape): Pt[][] {
  const from = { x: midX(a.box), y: midY(a.box) };
  const to = { x: midX(b.box), y: midY(b.box) };
  if (Math.abs(from.y - to.y) < LEVEL || Math.abs(from.x - to.x) < LEVEL) return [[from, to]];
  const mid = (from.x + to.x) / 2;
  return [
    [from, { x: to.x, y: from.y }, to],
    [from, { x: from.x, y: to.y }, to],
    [from, { x: mid, y: from.y }, { x: mid, y: to.y }, to],
  ];
}

// excursions: a forward flow that leaves the vertical span of its two shapes by more than 40 px
// although a direct or one-elbow route between them is clear of other shapes.
// mainBranchBent: a split whose main branch (BranchIntent) goes to a node of its own lane that is
// not on the split's row. negativeUp: another branch of such a split that goes to a node of its own
// lane above it. Splits without a signal in their flow text or end events are not judged.
export function measureBranches(plane: Plane, defs: El, obstaclesOf: (edge: Plane['edges'][number]) => Shape[], q: LayoutQuality): void {
  const { bySource, laneOf } = readFlows(defs);
  const outgoingOf = (node: El) => bySource.get(node) ?? [];
  const sequence = plane.edges.filter((e) => isFlow(e.el));
  const note = (metric: 'excursions' | 'mainBranchBent' | 'negativeUp', id: string) => {
    q.soft[metric] += 1;
    q.notes.push(`${metric} ${id}`);
  };

  for (const edge of sequence) {
    const { source, target } = edge;
    if (!source || !target || target.box.x < source.box.x + source.box.width - LEVEL) continue;
    const top = Math.min(source.box.y, target.box.y);
    const bottom = Math.max(source.box.y + source.box.height, target.box.y + target.box.height);
    const ys = edge.pts.map((p) => p.y);
    if (Math.min(...ys) >= top - EXCURSION && Math.max(...ys) <= bottom + EXCURSION) continue;
    const obstacles = obstaclesOf(edge);
    if (directRoutes(source, target).some((route) => !obstacles.some((s) => routeHits(route, s.box)))) note('excursions', edge.id);
  }

  const shapeOf = new Map(plane.shapes.map((s) => [s.el, s]));
  for (const gateway of plane.shapes.filter((s) => s.el.$type.endsWith('Gateway'))) {
    const flows = outgoingOf(gateway.el).filter((f) => sequence.some((e) => e.el === f));
    const result = classifyBranches(gateway.el, flows, outgoingOf);
    if (!result.classified) continue;
    const sameLane = (t: Shape) => laneOf.get(t.el) === laneOf.get(gateway.el);
    const targetOf = (flow: El) => shapeOf.get(flow.targetRef as El);
    const main = targetOf(result.main);
    if (main && sameLane(main) && Math.abs(midY(main.box) - midY(gateway.box)) > LEVEL) note('mainBranchBent', result.main.id as string);
    for (const flow of result.ordered) {
      const t = targetOf(flow);
      if (t && sameLane(t) && midY(t.box) < midY(gateway.box) - LEVEL) note('negativeUp', flow.id as string);
    }
  }
}
