import { BpmnModdle, type ModdleElement } from 'bpmn-moddle';
import { bottom, routeMessageFlow, type Box, type Pt } from './messageRoute';

// bpmn-auto-layout (pinned alpha) stacks pools by message-flow score, not in declared order, and
// validateLayoutXml rejects that. This puts the pools back in declared order: it restacks the pool
// bands with the gaps the library drew, moves everything a pool owns with its band and reroutes the
// flows that cross between pools. Any input it does not fully understand comes back unchanged.

type El = ModdleElement;
type Moddle = BpmnModdle & {
  create(type: string, attrs: Pt): El;
  toXML(element: El, options: { format: boolean }): Promise<{ xml: string }>;
};

const TOLERANCE = 1;
const CONTAINERS = ['bpmn:Participant', 'bpmn:Lane', 'bpmn:Group'];

const list = (el: El | undefined, key: string): El[] => {
  const value = el?.[key];
  return Array.isArray(value) ? (value as El[]) : [];
};
const idOf = (value: unknown): string | undefined => (value as El | undefined)?.id;
const boxOf = (shape: El): Box => shape.bounds as Box;

// Element id -> id of the participant that owns it, and flow element id -> enclosing subprocess id.
function ownership(roots: El[], participants: El[]) {
  const owner = new Map<string, string>();
  const parent = new Map<string, string>();
  const processOwner = new Map<string, string>();
  for (const p of participants) {
    if (!p.id) continue;
    owner.set(p.id, p.id);
    const process = idOf(p.processRef);
    if (process) processOwner.set(process, p.id);
  }
  const claimLanes = (lanes: El[], pid: string) => {
    for (const lane of lanes) {
      if (lane.id) owner.set(lane.id, pid);
      claimLanes(list(lane.childLaneSet as El | undefined, 'lanes'), pid);
    }
  };
  const claim = (container: El, pid: string, subprocess?: string) => {
    for (const laneSet of list(container, 'laneSets')) claimLanes(list(laneSet, 'lanes'), pid);
    for (const el of [...list(container, 'flowElements'), ...list(container, 'artifacts')]) {
      if (!el.id) continue;
      owner.set(el.id, pid);
      if (subprocess) parent.set(el.id, subprocess);
      for (const a of [...list(el, 'dataInputAssociations'), ...list(el, 'dataOutputAssociations')]) {
        if (a.id) owner.set(a.id, pid);
      }
      if (Array.isArray(el.flowElements)) claim(el, pid, el.id);
    }
  };
  for (const root of roots) {
    const pid = root.$type === 'bpmn:Process' ? processOwner.get(root.id ?? '') : undefined;
    if (pid) claim(root, pid);
  }
  return { owner, parent };
}

function move(pe: El, dy: number) {
  if (dy === 0) return;
  if (pe.bounds) boxOf(pe).y += dy;
  for (const w of list(pe, 'waypoint')) w.y = (w.y as number) + dy;
  const label = (pe.label as El | undefined)?.bounds as Box | undefined;
  if (label) label.y += dy;
}

async function restore(xml: string): Promise<string | null> {
  const moddle = new BpmnModdle() as Moddle;
  const { rootElement: defs } = await moddle.fromXML(xml);
  const roots = list(defs, 'rootElements');
  const collabs = roots.filter((r) => r.$type === 'bpmn:Collaboration');
  if (collabs.length !== 1) return null;
  const participants = list(collabs[0], 'participants');
  const planes = list(defs, 'diagrams')
    .map((d) => d.plane as El)
    .filter((p) => idOf(p?.bpmnElement) === collabs[0].id);
  if (participants.length < 2 || planes.length !== 1) return null;

  const planeElements = list(planes[0], 'planeElement');
  const shapes = new Map<string, El>();
  for (const pe of planeElements) {
    const id = idOf(pe.bpmnElement);
    if (pe.$type !== 'bpmndi:BPMNShape' || !id || !pe.bounds) continue;
    if (shapes.has(id)) return null;
    shapes.set(id, pe);
  }

  const bands: { id: string; box: Box }[] = [];
  for (const p of participants) {
    const shape = p.id ? shapes.get(p.id) : undefined;
    if (!p.id || !shape) return null;
    bands.push({ id: p.id, box: boxOf(shape) });
  }
  // Same order rule as validateLayoutXml (top to bottom, ties by id), and black-box pools (no
  // process) are restacked too, although validateLayoutXml leaves them out.
  const byY = [...bands].sort((a, b) => a.box.y - b.box.y || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const ids = (items: typeof bands) => items.map((b) => b.id).join(',');
  if (ids(byY) === ids(bands)) return null;
  for (let i = 1; i < byY.length; i++) {
    if (byY[i].box.y < bottom(byY[i - 1].box) - TOLERANCE) return null;
  }

  const gaps = byY.slice(1).map((b, i) => b.box.y - bottom(byY[i].box));
  const shift = new Map<string, number>();
  let top = byY[0].box.y;
  bands.forEach((b, i) => {
    shift.set(b.id, top - b.box.y);
    top += b.box.height + (gaps[i] ?? 0);
  });

  const { owner, parent } = ownership(roots, participants);
  const crossing: El[] = [];
  for (const pe of planeElements) {
    const el = pe.bpmnElement as El | undefined;
    if (!el?.id) return null;
    if (el.$type === 'bpmn:MessageFlow') {
      const from = owner.get(idOf(el.sourceRef) ?? '');
      const to = owner.get(idOf(el.targetRef) ?? '');
      if (!from || !to) return null;
      if (from === to) move(pe, shift.get(from) ?? 0);
      else crossing.push(pe);
      continue;
    }
    const pid = owner.get(el.id);
    if (!pid) return null;
    // A sequence flow or association whose ends sit in two pools cannot just move.
    const ends = [el.sourceRef, el.targetRef];
    if (ends.every((end) => end && !Array.isArray(end)) && ends.some((end) => owner.get(idOf(end) ?? '') !== pid)) {
      return null;
    }
    move(pe, shift.get(pid) ?? 0);
  }

  // A shape that sticks out of its pool must not land inside another pool.
  for (const [id, shape] of shapes) {
    const pid = owner.get(id);
    if (!pid || id === pid) continue;
    const b = boxOf(shape);
    const clash = bands.some(({ id: other, box }) => {
      if (other === pid) return false;
      const w = Math.min(b.x + b.width, box.x + box.width) - Math.max(b.x, box.x);
      const h = Math.min(bottom(b), bottom(box)) - Math.max(b.y, box.y);
      return w > 0 && h > 0;
    });
    if (clash) return null;
  }

  const blocks = [...shapes]
    .filter(([, s]) => !CONTAINERS.includes((s.bpmnElement as El).$type))
    .map(([id, s]) => ({ id, box: boxOf(s) }));
  const sorted = [...bands].sort((a, b) => a.box.y - b.box.y);
  const gapYs = sorted.slice(1).map((b, i) => (bottom(sorted[i].box) + b.box.y) / 2);
  for (const pe of crossing) {
    const flow = pe.bpmnElement as El;
    const [from, to] = [idOf(flow.sourceRef), idOf(flow.targetRef)];
    const s = from ? shapes.get(from) : undefined;
    const t = to ? shapes.get(to) : undefined;
    if (!from || !to || !s || !t) return null;
    // Enclosing subprocesses of an end are crossed on purpose, not obstacles.
    const skip = new Set([from, to]);
    for (let id = parent.get(from); id; id = parent.get(id)) skip.add(id);
    for (let id = parent.get(to); id; id = parent.get(id)) skip.add(id);
    const old = list(pe, 'waypoint');
    const route = routeMessageFlow(
      boxOf(s),
      boxOf(t),
      { s: old[0]?.x as number | undefined, t: old[old.length - 1]?.x as number | undefined },
      blocks.filter((b) => !skip.has(b.id)).map((b) => b.box),
      gapYs,
    );
    if (!route) return null;
    pe.waypoint = route.map((p) => moddle.create('dc:Point', p));
    pe.label = undefined;
  }

  return (await moddle.toXML(defs, { format: true })).xml;
}

export async function restoreParticipantOrder(xml: string): Promise<string> {
  try {
    return (await restore(xml)) ?? xml;
  } catch {
    return xml;
  }
}
