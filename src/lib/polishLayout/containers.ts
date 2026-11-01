import { BpmnModdle } from 'bpmn-moddle';
import { bottom, midX, midY, type Box } from './geometry';
import { list, type El, type Moddle } from './model';

// Pools and lanes after the layout engine. The engine draws a child lane at the left edge of its
// parent, so the parent has no header strip of its own and lane names print on top of each other;
// it draws an empty lane 60 px high; and it puts the first column 40 px into the lane, so a wide
// start label runs into the lane header. (It gives all pools one left edge and one width.)
// Here every leaf lane gets at least MIN_LANE of height (the space is inserted, everything below
// moves down), every pool grows to the left until each child lane sits one header strip inside its
// parent and no shape, label or line touches a header strip, and all pools keep sharing one left
// edge and one width. Shapes, labels and flows never move sideways.

export const HEADER = 30;
export const CLEAR = 4;
export const MIN_LANE = 120;
// Room kept between a label and the right edge of its pool.
const LABEL_MARGIN = 8;

// Lane id -> id of its parent lane or pool.
export function containerParents(defs: El): Map<string, string> {
  const poolOf = new Map<string, string>();
  for (const root of list(defs, 'rootElements')) {
    for (const p of list(root, 'participants')) {
      const process = (p.processRef as El | undefined)?.id;
      if (process && p.id) poolOf.set(process, p.id);
    }
  }
  const parents = new Map<string, string>();
  const walk = (lanes: El[], parent: string) => {
    for (const lane of lanes) {
      if (!lane.id) continue;
      parents.set(lane.id, parent);
      walk(list(lane.childLaneSet as El | undefined, 'lanes'), lane.id);
    }
  };
  for (const root of list(defs, 'rootElements')) {
    const pool = poolOf.get(root.id ?? '');
    if (pool) for (const set of list(root, 'laneSets')) walk(list(set, 'lanes'), pool);
  }
  return parents;
}

// Header strips to the left of the content of a lane: its pool's, its ancestors' and its own.
export function headersOf(id: string, parents: Map<string, string>): number {
  let n = 1;
  for (let at = parents.get(id); at; at = parents.get(at)) n += 1;
  return n;
}

type Item = { box: Box; pe: El };
const labelBox = (pe: El) => (pe.label as El | undefined)?.bounds as Box | undefined;

// Inserts `d` of height at `line`: what starts below moves down, a container across it grows.
function stretch(planeElements: El[], line: number, d: number, isContainer: (pe: El) => boolean): void {
  for (const pe of planeElements) {
    const b = pe.bounds as Box | undefined;
    if (b && isContainer(pe)) {
      if (b.y >= line) b.y += d;
      else if (bottom(b) >= line) b.height += d;
    } else if (b && midY(b) >= line) b.y += d;
    for (const w of list(pe, 'waypoint')) if ((w.y as number) >= line) w.y = (w.y as number) + d;
    const label = labelBox(pe);
    if (label && midY(label) >= line) label.y += d;
  }
}

function fitPlane(plane: El, parents: Map<string, string>): boolean {
  const planeElements = list(plane, 'planeElement');
  const shapeOf = (type: string) =>
    planeElements.filter((pe) => pe.$type === 'bpmndi:BPMNShape' && pe.bounds && (pe.bpmnElement as El | undefined)?.$type === type);
  const pools = shapeOf('bpmn:Participant');
  const lanes = shapeOf('bpmn:Lane').filter((pe) => parents.has((pe.bpmnElement as El).id ?? ''));
  if (pools.length === 0) return false;
  const containers = new Set([...pools, ...lanes]);
  const idOf = (pe: El) => (pe.bpmnElement as El).id as string;
  const box = (pe: El) => pe.bounds as Box;
  let changed = false;

  const parentIds = new Set(parents.values());
  const thin = lanes.filter((pe) => !parentIds.has(idOf(pe)) && box(pe).height < MIN_LANE);
  for (const pe of thin.sort((a, b) => box(b).y - box(a).y)) {
    stretch(planeElements, bottom(box(pe)), MIN_LANE - box(pe).height, (other) => containers.has(other));
    changed = true;
  }

  // Everything a header strip must stay clear of: shapes, labels and the bends of flows.
  const items: Item[] = [];
  const labels: Box[] = [];
  for (const pe of planeElements) {
    const type = (pe.bpmnElement as El | undefined)?.$type;
    if (!type || containers.has(pe) || type === 'bpmn:Group') continue;
    if (pe.bounds) items.push({ box: box(pe), pe });
    const label = labelBox(pe);
    if (label) items.push({ box: label, pe });
    // Message flow names sit between pools on purpose.
    if (label && type !== 'bpmn:MessageFlow') labels.push(label);
    if (type === 'bpmn:MessageFlow') continue;
    for (const w of list(pe, 'waypoint')) items.push({ box: { x: w.x as number, y: w.y as number, width: 0, height: 0 }, pe });
  }
  const left = new Map(pools.map((pe) => [pe, box(pe).x]));
  for (const { box: b } of items) {
    const at = { x: midX(b), y: midY(b) };
    const inside = (c: El) => at.y >= box(c).y && at.y <= bottom(box(c)) && at.x >= box(c).x && at.x <= box(c).x + box(c).width;
    const pool = pools.find(inside);
    if (!pool) continue;
    const lane = lanes
      .filter(inside)
      .sort((a, c) => headersOf(idOf(c), parents) - headersOf(idOf(a), parents))[0];
    const headers = lane ? headersOf(idOf(lane), parents) : 1;
    left.set(pool, Math.min(left.get(pool)!, Math.floor(b.x - CLEAR - HEADER * headers)));
  }

  const x = Math.min(...left.values());
  // A label that runs past the right edge of the pool it starts in widens every pool to hold it.
  const labelEdge = labels.filter((b) => pools.some((c) => midY(b) >= box(c).y && midY(b) <= bottom(box(c)) && b.x >= box(c).x && b.x < box(c).x + box(c).width)).map((b) => Math.ceil(b.x + b.width + LABEL_MARGIN));
  const r = Math.max(...pools.map((pe) => box(pe).x + box(pe).width), ...labelEdge);
  // A message flow routed round the left of all pools keeps its distance from the new left edge.
  const shift = Math.min(...pools.map((pe) => box(pe).x)) - x;
  if (shift > 0) {
    const outside = x + shift;
    for (const pe of planeElements) {
      if ((pe.bpmnElement as El | undefined)?.$type !== 'bpmn:MessageFlow') continue;
      for (const w of list(pe, 'waypoint')) if ((w.x as number) < outside) w.x = (w.x as number) - shift;
      const label = labelBox(pe);
      if (label && midX(label) < outside) label.x -= shift;
    }
  }
  for (const pe of pools) {
    if (box(pe).x === x && box(pe).width === r - x) continue;
    Object.assign(box(pe), { x, width: r - x });
    changed = true;
  }
  for (const pe of lanes) {
    const laneX = x + HEADER * (headersOf(idOf(pe), parents) - 1);
    if (box(pe).x === laneX && box(pe).width === r - laneX) continue;
    Object.assign(box(pe), { x: laneX, width: r - laneX });
    changed = true;
  }
  return changed;
}

export async function fitContainers(xml: string): Promise<string> {
  try {
    const moddle = new BpmnModdle() as Moddle;
    const { rootElement: defs } = await moddle.fromXML(xml);
    const parents = containerParents(defs);
    let changed = false;
    for (const diagram of list(defs, 'diagrams')) {
      const plane = diagram.plane as El | undefined;
      if (plane && fitPlane(plane, parents)) changed = true;
    }
    return changed ? (await moddle.toXML(defs, { format: true })).xml : xml;
  } catch {
    return xml;
  }
}
