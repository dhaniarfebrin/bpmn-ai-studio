import { BpmnModdle } from 'bpmn-moddle';
import { validateLayoutXml } from './layoutValidate';
import { measureBranches } from './layoutQuality/branches';
import { measureEdges } from './layoutQuality/edges';
import { bendsOf, contains, crossings, inflate, midX, midY, overlaps, routeHits, type Box, type Pt } from './polishLayout/geometry';
import { branchSegment } from './polishLayout/branchLabels';
import { CLEAR, containerParents, HEADER, MIN_LANE } from './polishLayout/containers';
import { labelBreaksWord, taskTextFits } from './polishLayout/labelText';
import { isBranch } from './polishLayout/labels';
import { labelledShape, list, readPlanes, type Edge, type El, type Plane, type Shape } from './polishLayout/model';

// Metrics on a laid-out diagram, for the layout corpus test. Hard defects make a diagram wrong or
// hard to read and should never happen; soft metrics are things to keep low. Labels are measured
// at the size bpmn-js really draws them. Pure and deterministic.

export interface LayoutQuality {
  hard: {
    nodeOverlap: number;
    edgeThroughShape: number;
    endpointOffOutline: number;
    diagonalSegment: number;
    labelOverShape: number;
    nodeOutsideLane: number;
    participantOrder: number;
    headerOverlap: number;
    poolMisaligned: number;
    thinLane: number;
    labelBreaksWord: number;
    messageThroughPool: number;
    taskTextOverIcon: number;
  };
  soft: {
    labelOverLabel: number;
    labelOverEdge: number;
    gatewaySharedLines: number;
    crossings: number;
    bends: number;
    branchLabelFar: number;
    labelOnBorder: number;
    labelTall: number;
    sharedSegments: number;
    doubleTracks: number;
    arrowCrossings: number;
    shapeHugs: number;
    sameSideFlows: number;
    detours: number;
    excursions: number;
    mainBranchBent: number;
    negativeUp: number;
    labelOutsideContainer: number;
  };
  area: number;
  // One line per hard defect: "<metric> <ids>".
  defects: string[];
  // One line per label collision or shared gateway line: "<metric> <ids>".
  notes: string[];
}

const OUTLINE_TOLERANCE = 2;
const LANE_TOLERANCE = 1;

const isBoundary = (s: Shape) => s.el.$type === 'bpmn:BoundaryEvent';
const isArtifact = (s: Shape) =>
  s.el.$type.startsWith('bpmn:Data') || s.el.$type === 'bpmn:TextAnnotation' || s.el.$type === 'bpmn:Group';
const hostOf = (s: Shape) => (s.el.attachedToRef as El | undefined)?.id;
const nodes = (plane: Plane) => plane.shapes.filter((s) => !s.container);

// Distance from a point to the drawn outline of a shape: circle for events, diamond for gateways,
// rectangle for everything else.
function outlineDistance(p: Pt, s: Shape): number {
  const type = s.el.$type;
  const cx = midX(s.box);
  const cy = midY(s.box);
  const a = s.box.width / 2;
  const b = s.box.height / 2;
  const dx = Math.abs(p.x - cx);
  const dy = Math.abs(p.y - cy);
  if (type.endsWith('Event')) return Math.abs(Math.hypot(dx, dy) - a);
  if (type.endsWith('Gateway')) return (Math.abs(dx / a + dy / b - 1) * a * b) / Math.hypot(a, b);
  const ox = Math.max(dx - a, 0);
  const oy = Math.max(dy - b, 0);
  if (ox > 0 || oy > 0) return Math.hypot(ox, oy);
  return Math.min(a - dx, b - dy);
}

// Expanded subprocesses around a shape: an edge may cross into the scope of its own end.
const encloses = (container: Shape, end: Shape | undefined) =>
  !!end && container.expanded && container !== end && contains(container.box, end.box);

function edgeObstacles(plane: Plane, edge: Edge): Shape[] {
  return nodes(plane).filter(
    (s) => s !== edge.source && s !== edge.target && !encloses(s, edge.source) && !encloses(s, edge.target),
  );
}

function labelBoxes(plane: Plane): [string, Box][] {
  return [...plane.pending, ...plane.labels];
}

// Gateways with two flows that leave (or arrive) by the same point in the same direction, once per
// gateway and direction.
function sharedLines(plane: Plane): string[] {
  const shared: string[] = [];
  for (const gateway of plane.shapes.filter((s) => s.el.$type.endsWith('Gateway'))) {
    for (const leaving of [true, false]) {
      const keys = new Map<string, number>();
      for (const edge of plane.edges) {
        if (edge.el.$type !== 'bpmn:SequenceFlow' || (leaving ? edge.source : edge.target) !== gateway) continue;
        const pts = leaving ? edge.pts : [...edge.pts].reverse();
        const key = `${pts[0].x},${pts[0].y},${Math.sign(pts[1].x - pts[0].x)},${Math.sign(pts[1].y - pts[0].y)}`;
        keys.set(key, (keys.get(key) ?? 0) + 1);
      }
      for (const n of keys.values()) if (n > 1) shared.push(`${gateway.id} ${leaving ? 'out' : 'in'}`);
    }
  }
  return shared;
}

// Flow node id -> participant id, for nodes of a process drawn in a pool.
function poolOfNode(defs: El): Map<string, string> {
  const processPool = new Map<string, string>();
  for (const root of list(defs, 'rootElements')) {
    for (const p of list(root, 'participants')) {
      const process = (p.processRef as El | undefined)?.id;
      if (process && p.id) processPool.set(process, p.id);
    }
  }
  const owner = new Map<string, string>();
  const walk = (els: El[], pool: string) => {
    for (const el of els) {
      if (el.id && el.$type !== 'bpmn:SequenceFlow') owner.set(el.id, pool);
      walk(list(el, 'flowElements'), pool);
    }
  };
  for (const root of list(defs, 'rootElements')) {
    const pool = processPool.get(root.id ?? '');
    if (pool) walk(list(root, 'flowElements'), pool);
  }
  return owner;
}

const within = (inner: Box, outer: Box, tol: number) =>
  inner.x >= outer.x - tol &&
  inner.y >= outer.y - tol &&
  inner.x + inner.width <= outer.x + outer.width + tol &&
  inner.y + inner.height <= outer.y + outer.height + tol;

// Pools and lanes: a header strip with a child lane, a shape, a label or a flow bend on it (a lane
// name printed on its child or a start label over the lane name), pools with different left edges
// or widths, and a leaf lane squashed below MIN_LANE.
function measureContainers(plane: Plane, parents: Map<string, string>, flag: (metric: keyof LayoutQuality['hard'], detail: string) => void): void {
  const pools = plane.shapes.filter((s) => s.el.$type === 'bpmn:Participant');
  const lanes = plane.shapes.filter((s) => s.el.$type === 'bpmn:Lane');
  const parentIds = new Set(parents.values());
  const strip = (s: Shape, clear: number): Box => ({ x: s.box.x, y: s.box.y, width: HEADER + clear, height: s.box.height });
  const things: [string, Box][] = [
    ...plane.shapes.filter((s) => !s.container).map((s): [string, Box] => [s.id, s.box]),
    ...labelBoxes(plane),
    ...plane.edges
      .filter((e) => e.el.$type !== 'bpmn:MessageFlow')
      .flatMap((e) => e.pts.map((p): [string, Box] => [e.id, { x: p.x, y: p.y, width: 0.5, height: 0.5 }])),
  ];
  for (const c of [...pools, ...lanes]) {
    for (const lane of lanes) {
      if (parents.get(lane.id) === c.id && overlaps(strip(c, 0), lane.box)) flag('headerOverlap', `${lane.id} on ${c.id}`);
    }
    const hits = new Set(things.filter(([, box]) => overlaps(strip(c, CLEAR), box) && overlaps(c.box, box)).map(([id]) => id));
    for (const id of hits) flag('headerOverlap', `${id} on ${c.id}`);
  }
  for (const p of pools.slice(1)) {
    if (Math.abs(p.box.x - pools[0].box.x) > 1 || Math.abs(p.box.width - pools[0].box.width) > 1) {
      flag('poolMisaligned', `${p.id} ${pools[0].id}`);
    }
  }
  for (const lane of lanes) {
    if (!parentIds.has(lane.id) && lane.box.height < MIN_LANE - LANE_TOLERANCE) flag('thinLane', lane.id);
  }
}

const BRANCH_LABEL_REACH = 30;
const BORDER_BAND = 5;
const TWO_LINES = 27;
const ACTIVITY = /Task$|^bpmn:(CallActivity|SubProcess|Transaction|AdHocSubProcess)$/;

// Branch names more than 30 px from where their branch starts, labels on (or within 5 px of) a lane
// or pool border, labels of three lines or more, and (hard) labels that bpmn-js draws with a word
// cut in two.
function measureLabels(plane: Plane, q: LayoutQuality): void {
  const note = (metric: 'branchLabelFar' | 'labelOnBorder' | 'labelTall', id: string) => {
    q.soft[metric] += 1;
    q.notes.push(`${metric} ${id}`);
  };
  for (const edge of plane.edges.filter(isBranch)) {
    const box = plane.labels.get(edge.id);
    if (!box) continue;
    const [a] = branchSegment(plane, edge);
    const dx = Math.max(box.x - a.x, 0, a.x - box.x - box.width);
    const dy = Math.max(box.y - a.y, 0, a.y - box.y - box.height);
    if (Math.hypot(dx, dy) > BRANCH_LABEL_REACH) note('branchLabelFar', edge.id);
  }
  const borders = plane.shapes.filter((s) => s.el.$type === 'bpmn:Participant' || s.el.$type === 'bpmn:Lane');
  for (const [id, box] of labelBoxes(plane)) {
    const band = inflate(box, BORDER_BAND);
    if (borders.some((c) => overlaps(band, c.box) && !contains(c.box, band))) note('labelOnBorder', id);
    if (box.height > TWO_LINES) note('labelTall', id);
  }
  const named = [...plane.shapes.filter(labelledShape), ...plane.edges.filter((e) => e.name)];
  for (const { id, el, pe } of named) {
    const bounds = (pe.label as El | undefined)?.bounds as Box | undefined;
    if (bounds && labelBreaksWord(el.name as string, bounds.width)) {
      q.hard.labelBreaksWord += 1;
      q.defects.push(`labelBreaksWord ${id}`);
    }
  }
  // (hard) Task names drawn over the type icon, out of the task, or with a word cut in two.
  for (const s of plane.shapes.filter((s) => !s.container && !s.expanded && ACTIVITY.test(s.el.$type))) {
    const name = (s.el.name ?? '').trim();
    if (!name || taskTextFits(s.el.$type, name, s.box.width, s.box.height)) continue;
    q.hard.taskTextOverIcon += 1;
    q.defects.push(`taskTextOverIcon ${s.id}`);
  }
}

function measurePlane(plane: Plane, defs: El, owner: Map<string, string>, parents: Map<string, string>, q: LayoutQuality): void {
  const flag = (metric: keyof LayoutQuality['hard'], detail: string) => {
    q.hard[metric] += 1;
    q.defects.push(`${metric} ${detail}`);
  };
  const shapes = nodes(plane);
  const byId = new Map(plane.shapes.map((s) => [s.id, s]));
  measureContainers(plane, parents, flag);

  for (let i = 0; i < shapes.length; i++) {
    for (let j = i + 1; j < shapes.length; j++) {
      const [a, b] = [shapes[i], shapes[j]];
      if (!overlaps(a.box, b.box) || contains(a.box, b.box) || contains(b.box, a.box)) continue;
      if (hostOf(a) === b.id || hostOf(b) === a.id) continue;
      flag('nodeOverlap', `${a.id} ${b.id}`);
    }
  }

  for (const edge of plane.edges) {
    for (const s of edgeObstacles(plane, edge)) {
      if (routeHits(edge.pts, s.box)) flag('edgeThroughShape', `${edge.id} ${s.id}`);
    }
    const ends: [Shape | undefined, Pt][] = [
      [edge.source, edge.pts[0]],
      [edge.target, edge.pts[edge.pts.length - 1]],
    ];
    for (const [end, p] of ends) {
      if (end && outlineDistance(p, end) > OUTLINE_TOLERANCE) flag('endpointOffOutline', `${edge.id} ${end.id}`);
    }
    if (edge.pts.some((p, i) => i > 0 && Math.abs(p.x - edge.pts[i - 1].x) > 0.5 && Math.abs(p.y - edge.pts[i - 1].y) > 0.5)) {
      flag('diagonalSegment', edge.id);
    }
    q.soft.bends += bendsOf(edge.pts);
  }
  for (let i = 0; i < plane.edges.length; i++) {
    for (let j = i + 1; j < plane.edges.length; j++) q.soft.crossings += crossings(plane.edges[i].pts, plane.edges[j].pts);
  }

  const labels = labelBoxes(plane);
  labels.forEach(([id, box], i) => {
    for (const s of shapes) {
      if (overlaps(box, s.box) && !(s.expanded && contains(s.box, box))) flag('labelOverShape', `${id} ${s.id}`);
    }
    for (const [other, room] of labels.slice(i + 1)) {
      if (!overlaps(box, room)) continue;
      q.soft.labelOverLabel += 1;
      q.notes.push(`labelOverLabel ${id} ${other}`);
    }
    for (const edge of plane.edges) {
      if (!routeHits(edge.pts, box)) continue;
      q.soft.labelOverEdge += 1;
      q.notes.push(`labelOverEdge ${id} ${edge.id}`);
    }
  });
  measureEdges(plane, owner, q);
  for (const id of sharedLines(plane)) {
    q.soft.gatewaySharedLines += 1;
    q.notes.push(`gatewaySharedLines ${id}`);
  }

  measureLabels(plane, q);
  measureBranches(plane, defs, (edge) => edgeObstacles(plane, edge), q);

  // A shape or sequence flow name that is not inside the pool of the shape it belongs to (message
  // flow names sit between pools on purpose).
  const sequenceSource = new Map(plane.edges.filter((e) => e.el.$type === 'bpmn:SequenceFlow').map((e) => [e.id, e.source?.id ?? '']));
  for (const [id, box] of labelBoxes(plane)) {
    const pool = byId.get(owner.get(sequenceSource.get(id) ?? id) ?? '');
    if (!pool || within(box, pool.box, LANE_TOLERANCE)) continue;
    q.soft.labelOutsideContainer += 1;
    q.notes.push(`labelOutsideContainer ${id} ${pool.id}`);
  }

  // Lanes are checked by validateLayoutXml; here every node of a pool's process must sit in the pool.
  for (const s of shapes) {
    const pool = byId.get(owner.get(s.id) ?? '');
    if (!pool || isArtifact(s)) continue;
    const box = isBoundary(s) ? { x: midX(s.box), y: midY(s.box), width: 0, height: 0 } : s.box;
    if (!within(box, pool.box, LANE_TOLERANCE)) flag('nodeOutsideLane', `${s.id} ${pool.id}`);
  }

  if (shapes.length > 0 || plane.shapes.length > 0) {
    const all = plane.shapes.map((s) => s.box);
    const x0 = Math.min(...all.map((b) => b.x));
    const y0 = Math.min(...all.map((b) => b.y));
    const x1 = Math.max(...all.map((b) => b.x + b.width));
    const y1 = Math.max(...all.map((b) => b.y + b.height));
    q.area += Math.round((x1 - x0) * (y1 - y0));
  }
}

export async function layoutQuality(xml: string): Promise<LayoutQuality> {
  const q: LayoutQuality = {
    hard: {
      nodeOverlap: 0,
      edgeThroughShape: 0,
      endpointOffOutline: 0,
      diagonalSegment: 0,
      labelOverShape: 0,
      nodeOutsideLane: 0,
      participantOrder: 0,
      headerOverlap: 0,
      poolMisaligned: 0,
      thinLane: 0,
      labelBreaksWord: 0,
      messageThroughPool: 0,
      taskTextOverIcon: 0,
    },
    soft: {
      labelOverLabel: 0,
      labelOverEdge: 0,
      gatewaySharedLines: 0,
      crossings: 0,
      bends: 0,
      branchLabelFar: 0,
      labelOnBorder: 0,
      labelTall: 0,
      sharedSegments: 0,
      doubleTracks: 0,
      arrowCrossings: 0,
      shapeHugs: 0,
      sameSideFlows: 0,
      detours: 0,
      excursions: 0,
      mainBranchBent: 0,
      negativeUp: 0,
      labelOutsideContainer: 0,
    },
    area: 0,
    defects: [],
    notes: [],
  };
  const { rootElement: defs } = await new BpmnModdle().fromXML(xml);
  const owner = poolOfNode(defs);
  const parents = containerParents(defs);
  for (const plane of readPlanes(defs)) measurePlane(plane, defs, owner, parents, q);
  for (const issue of (await validateLayoutXml(xml)).issues) {
    const metric = issue.code === 'node-outside-lane' ? 'nodeOutsideLane' : issue.code === 'participant-order' ? 'participantOrder' : undefined;
    if (!metric) continue;
    q.hard[metric] += 1;
    q.defects.push(`${metric} ${issue.message}`);
  }
  return q;
}
