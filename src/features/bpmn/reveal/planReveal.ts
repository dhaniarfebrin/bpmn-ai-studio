import { t } from '@/i18n';
import { BLANK_START_EVENT_ID } from '@/lib/constants';
import { BEATS_THRESHOLD, BEAT_GAP, EASE, MAX_BEATS, REDUCED_FADE, TEMPO } from '@/lib/motion/tokens';
import { compress, cursorPlan, endOf, type Step, type Timeline, type Visit } from '@/lib/motion/timeline';
import type { BeforeMap, Pt, RevealEl } from './captureBefore';

// The viewbox of the canvas, read once per run: the camera stays still, so a diagram point maps to a fixed screen
// point (screen = (point - origin) * scale). width and height are the canvas container's size.
export type View = { x: number; y: number; scale: number; width: number; height: number };

// A step, with what the planner needs to place the cursor and order things.
type Planned = Step & { el?: RevealEl; visit?: boolean; arrivedBy?: string };

const isContainer = (el: RevealEl) => el.type === 'bpmn:Participant' || el.type === 'bpmn:Lane';
const isLabel = (el: RevealEl) => el.type === 'label';
const isConnection = (el: RevealEl) => !!el.waypoints;
const isSequenceFlow = (el: RevealEl) => el.type === 'bpmn:SequenceFlow';
// Data objects, stores, annotations and groups sit outside the flow: they fade in at the end.
const isAside = (el: RevealEl) => /^bpmn:(Data|TextAnnotation|Group)/.test(el.type);
const isComposite = (el: RevealEl | undefined) => !!el && /^bpmn:(SubProcess|Transaction|AdHocSubProcess)$/.test(el.type);

const visualOf = (el: RevealEl): Element | undefined => el.gfx.querySelector('.djs-visual') ?? undefined;
const lineOf = (el: RevealEl): SVGElement | undefined => el.gfx.querySelector<SVGElement>('.djs-visual > path') ?? undefined;
// The arrowhead is an inline style in bpmn-js (a property read, no style recalculation).
const markerOf = (path: SVGElement | undefined): string | undefined =>
  (path && (path.style.markerEnd || path.getAttribute('marker-end'))) || undefined;
const name = (el: { name: string }) => el.name.trim();

export const pathLength = (pts: Pt[]): number =>
  pts.reduce((sum, p, i) => (i ? sum + Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) : 0), 0);

const drawTime = (len: number) => Math.min(TEMPO.draw.max, Math.max(TEMPO.draw.min, len / TEMPO.draw.speed));

const drawing = (el: RevealEl) => t('reveal.drawing', { name: name(el) || t('reveal.aStep') });

// Generate when nothing of the old diagram is still on the canvas (an empty canvas, an image, a new diagram).
export function chooseMode(elements: RevealEl[], before: BeforeMap | null): 'generate' | 'edit' {
  if (!before) return 'generate';
  const now = new Set(elements.map((el) => el.id));
  for (const b of before.values()) {
    if (!isLabel(b) && b.id !== BLANK_START_EVENT_ID && now.has(b.id)) return 'edit';
  }
  return 'generate';
}

// What waits for another node: a boundary event for its task (same rank), the first nodes inside an expanded
// subprocess for the subprocess (one rank after).
function dependents(nodes: RevealEl[], byId: Map<string, RevealEl>, hasIncoming: Set<string>) {
  const map = new Map<string, { el: RevealEl; offset: number }[]>();
  const add = (hostId: string, el: RevealEl, offset: number) => {
    const list = map.get(hostId) ?? [];
    list.push({ el, offset });
    map.set(hostId, list);
  };
  const roots: RevealEl[] = [];
  for (const n of nodes) {
    if (n.host && byId.has(n.host)) add(n.host, n, 0);
    else if (n.parent && isComposite(byId.get(n.parent)) && !hasIncoming.has(n.id)) add(n.parent, n, 1);
    else if (!hasIncoming.has(n.id)) roots.push(n);
  }
  return { map, roots };
}

// BFS rank along sequence flows from nodes without incoming flows (start events first).
export function bfsRanks(nodes: RevealEl[], flows: RevealEl[]): Map<string, number> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out = new Map<string, string[]>(nodes.map((n) => [n.id, []]));
  const hasIncoming = new Set<string>();
  for (const f of flows) {
    if (!isSequenceFlow(f) || !f.source || !f.target || !out.has(f.source) || !byId.has(f.target)) continue;
    out.get(f.source)?.push(f.target);
    hasIncoming.add(f.target);
  }
  const { map: waiting, roots } = dependents(nodes, byId, hasIncoming);
  const rank = new Map<string, number>();
  const queue = [...roots].sort((a, b) => a.x - b.x || a.y - b.y).map((n) => n.id);
  for (const id of queue) rank.set(id, 0);
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    const r = rank.get(id) ?? 0;
    for (const next of out.get(id) ?? []) {
      if (!rank.has(next)) {
        rank.set(next, r + 1);
        queue.push(next);
      }
    }
    for (const d of waiting.get(id) ?? []) {
      if (!rank.has(d.el.id)) {
        rank.set(d.el.id, r + d.offset);
        queue.push(d.el.id);
      }
    }
  }
  // Unreached (loops only, disconnected): after the rest, left to right.
  let maxRank = Math.max(0, ...rank.values());
  for (const n of [...nodes].sort((a, b) => a.x - b.x)) if (!rank.has(n.id)) rank.set(n.id, ++maxRank);
  return rank;
}

const toScreen = (view: View, x: number, y: number) => ({ x: (x - view.x) * view.scale, y: (y - view.y) * view.scale });

function anchorOf(el: RevealEl): Pt {
  if (el.waypoints) return el.waypoints[Math.floor(el.waypoints.length / 2)] ?? { x: el.x, y: el.y };
  if (el.type.endsWith('Event')) return { x: el.x + el.w * 0.75, y: el.y + el.h * 0.8 };
  if (el.type.endsWith('Gateway')) return { x: el.x + el.w * 0.7, y: el.y + el.h * 0.75 };
  return { x: el.x + el.w - 10, y: el.y + el.h - 8 };
}

function onScreen(view: View, el: RevealEl): boolean {
  const a = toScreen(view, el.x, el.y);
  return a.x < view.width && a.y < view.height && a.x + el.w * view.scale > 0 && a.y + el.h * view.scale > 0;
}

// Compresses to the cap and places the cursor on the visits.
function finish(steps: Planned[], cap: number, view: View): Timeline {
  const total = compress(steps, cap);
  const draws = new Map<string, Planned>();
  for (const s of steps) if (s.effect === 'draw' && s.el) draws.set(s.el.id, s);
  const visits: Visit[] = [];
  let prevId: string | null = null;
  for (const s of steps.filter((step) => step.visit && step.el).sort((a, b) => a.at - b.at)) {
    const el = s.el as RevealEl;
    const a = anchorOf(el);
    const p = toScreen(view, a.x, a.y);
    const visit: Visit = { at: s.at, x: p.x, y: p.y };
    // The pen rides the line that made this node appear, when that line starts where the cursor was.
    const flow = s.arrivedBy ? draws.get(s.arrivedBy) : undefined;
    if (flow?.el?.waypoints && prevId !== null && prevId === flow.el.source) {
      const pts = flow.el.waypoints;
      const len = pathLength(pts) || 1;
      let acc = 0;
      visit.ride = pts.map((pt, i) => {
        if (i) acc += Math.hypot(pt.x - pts[i - 1].x, pt.y - pts[i - 1].y);
        const sp = toScreen(view, pt.x, pt.y);
        return { t: flow.at + (flow.dur * acc) / len, x: sp.x, y: sp.y };
      });
    }
    visits.push(visit);
    prevId = el.id;
  }
  return { steps, total, cursor: cursorPlan(visits, total) };
}

const drawStep = (f: RevealEl, at: number, extra: Partial<Planned> = {}): Planned => {
  const path = lineOf(f);
  const length = pathLength(f.waypoints ?? []);
  return { el: f, effect: 'draw', path, marker: markerOf(path), length, at, dur: drawTime(length), ease: TEMPO.draw.ease, ...extra };
};

const fadeStep = (el: RevealEl, at: number, dur = 220): Planned => ({ el, effect: 'fade', target: visualOf(el), at, dur, ease: EASE.out });

const appearStep = (el: RevealEl, at: number, extra: Partial<Planned> = {}): Planned => ({
  el,
  effect: 'appear',
  target: visualOf(el),
  at,
  dur: TEMPO.appear.dur,
  ease: TEMPO.appear.ease,
  from: TEMPO.appear.from,
  ...extra,
});

// A new diagram: containers wipe in, then nodes appear in flow order and their flows draw ("Pen": a node appears, its
// outgoing flows draw, the target appears when the first flow lands). Big diagrams are grouped into beats.
export function planGenerate(elements: RevealEl[], view: View): Timeline {
  const containers = elements
    .filter(isContainer)
    .sort((a, b) => (a.type === b.type ? a.y - b.y : a.type === 'bpmn:Participant' ? -1 : 1));
  const labels = elements.filter(isLabel);
  const connections = elements.filter(isConnection);
  const seqFlows = connections.filter(isSequenceFlow);
  const otherConnections = connections.filter((el) => !isSequenceFlow(el));
  const all = elements.filter((el) => !isContainer(el) && !isLabel(el) && !isConnection(el));
  const nodes = all.filter((el) => !isAside(el));
  const aside = all.filter(isAside);
  const rank = bfsRanks(nodes, seqFlows);
  const beats = all.length + connections.length > BEATS_THRESHOLD;
  const maxRank = Math.max(0, ...rank.values());
  const beatOf = (r: number) => (beats ? Math.floor((r * Math.min(MAX_BEATS, maxRank + 1)) / (maxRank + 1)) : r);

  const steps: Planned[] = [];
  containers.forEach((el, i) =>
    steps.push({
      el,
      effect: 'wipe',
      target: visualOf(el),
      at: i * 70,
      dur: TEMPO.wipe,
      ease: EASE.out,
      status: beats || el.type === 'bpmn:Lane' ? null : t('reveal.drawing', { name: name(el) || t('reveal.thePool') }),
    }),
  );
  const nodesStart = containers.length ? 260 : 0;
  const appearAt = new Map<string, number>();

  if (beats) {
    const byBeat = new Map<number, RevealEl[]>();
    for (const n of nodes) {
      const b = beatOf(rank.get(n.id) ?? 0);
      byBeat.set(b, [...(byBeat.get(b) ?? []), n]);
    }
    for (const [b, group] of [...byBeat.entries()].sort((a, c) => a[0] - c[0])) {
      group.sort((a, c) => a.y - c.y || a.x - c.x);
      group.forEach((n, i) => {
        const at = nodesStart + b * BEAT_GAP;
        appearAt.set(n.id, at);
        steps.push(appearStep(n, at, { status: i > 0 ? null : drawing(n), visit: i === 0 }));
      });
    }
    const nodesEnd = endOf(steps);
    for (const f of seqFlows) steps.push(drawStep(f, Math.max(0, (f.target ? appearAt.get(f.target) : undefined) ?? nodesEnd) - 60));
    const flowsEnd = endOf(steps);
    labels.forEach((l) => steps.push(fadeStep(l, flowsEnd - 200, 240)));
    [...aside, ...otherConnections].forEach((el) => steps.push(fadeStep(el, flowsEnd - 200, 240)));
  } else {
    const out = new Map<string, RevealEl[]>();
    for (const f of seqFlows) if (f.source) out.set(f.source, [...(out.get(f.source) ?? []), f]);
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const hasIncoming = new Set(seqFlows.map((f) => f.target).filter((id): id is string => !!id && byId.has(id)));
    const { map: waiting, roots } = dependents(nodes, byId, hasIncoming);
    const time = new Map<string, number>();
    const arrival = new Map<string, string>();
    [...roots].sort((a, b) => a.y - b.y).forEach((n, i) => time.set(n.id, nodesStart + i * TEMPO.rowGap));
    const done = new Set<string>();
    const flowAt = new Map<string, { f: RevealEl; at: number }>();
    while (done.size < nodes.length) {
      let next: RevealEl | null = null;
      for (const n of nodes) {
        if (!done.has(n.id) && time.has(n.id) && (!next || (time.get(n.id) as number) < (time.get(next.id) as number))) next = n;
      }
      if (!next) {
        // Unreachable leftovers (loops only, disconnected).
        const tmax = Math.max(nodesStart, ...time.values());
        nodes.filter((n) => !done.has(n.id)).forEach((n, i) => time.set(n.id, tmax + 120 + i * 60));
        continue;
      }
      done.add(next.id);
      const tn = time.get(next.id) as number;
      for (const d of waiting.get(next.id) ?? []) {
        if (!time.has(d.el.id)) time.set(d.el.id, tn + (d.offset ? TEMPO.appear.dur * 0.6 : 60));
      }
      for (const f of out.get(next.id) ?? []) {
        if (flowAt.has(f.id)) continue;
        const at = tn + TEMPO.appear.dur * 0.45;
        flowAt.set(f.id, { f, at });
        const land = at + drawTime(pathLength(f.waypoints ?? [])) - TEMPO.appear.dur * 0.15;
        const target = f.target;
        if (target && byId.has(target) && !done.has(target) && (!time.has(target) || land < (time.get(target) as number))) {
          time.set(target, land);
          arrival.set(target, f.id);
        }
      }
    }
    for (const n of nodes) {
      appearAt.set(n.id, time.get(n.id) as number);
      steps.push(appearStep(n, time.get(n.id) as number, { status: drawing(n), visit: true, arrivedBy: arrival.get(n.id) }));
    }
    for (const { f, at } of flowAt.values()) steps.push(drawStep(f, at));
    // A sequence flow whose source is not a node of the flow (never expected): draw it at the end.
    for (const f of seqFlows) if (!flowAt.has(f.id)) steps.push(drawStep(f, endOf(steps) - 100));
    const mainEnd = endOf(steps);
    aside.forEach((el, i) => steps.push(fadeStep(el, mainEnd - 140 + i * 25)));
    otherConnections.forEach((el, i) => steps.push(fadeStep(el, mainEnd - 100 + i * 25)));
    // A label follows its owner.
    const first = new Map<string, Planned>();
    for (const s of steps) if (s.el && !first.has(s.el.id)) first.set(s.el.id, s);
    for (const l of labels) {
      const owner = l.labelTarget ? first.get(l.labelTarget) : undefined;
      const at = owner ? owner.at + (owner.effect === 'draw' ? owner.dur : owner.dur * 0.6) : mainEnd - 100;
      steps.push(fadeStep(l, at));
    }
  }

  // Off-screen elements would be animated for nobody: they are simply final (static camera).
  const kept = steps.filter((s) => !s.el || isConnection(s.el) || onScreen(view, s.el));
  return finish(kept, TEMPO.capGenerate(all.length + connections.length + containers.length), view);
}

const pointsOf = (pts: Pt[] | undefined) => JSON.stringify(pts ?? []);

// An edit: only what changed moves. Removals fade out first, moved things glide, updated things pulse, then
// additions appear in op order with their label and connections.
export function planEdit(elements: RevealEl[], before: BeforeMap, changedIds: string[], view: View): Timeline {
  const byId = new Map(elements.map((el) => [el.id, el]));
  const steps: Planned[] = [];
  const removed = [...before.values()].filter((b) => !byId.has(b.id));
  const changed = changedIds.map((id) => byId.get(id)).filter((el): el is RevealEl => !!el);
  const added = changed.filter((el) => !before.has(el.id));
  const updated = changed.filter((el) => before.has(el.id) && !isConnection(el) && !isContainer(el));
  const moved: { el: RevealEl; dx: number; dy: number }[] = [];
  const rerouted: RevealEl[] = [];
  for (const el of elements) {
    const b = before.get(el.id);
    if (!b || isContainer(el)) continue;
    if (isConnection(el)) {
      if (pointsOf(b.waypoints) !== pointsOf(el.waypoints)) rerouted.push(el);
    } else if (Math.abs(b.x - el.x) > 0.5 || Math.abs(b.y - el.y) > 0.5) {
      moved.push({ el, dx: b.x - el.x, dy: b.y - el.y });
    }
  }
  const addedContainers = added.filter(isContainer);
  const addedShapes = added.filter((el) => !isConnection(el) && !isContainer(el));
  const addedFlows = added.filter(isConnection);
  const movedSet = new Set(moved.map((m) => m.el));
  const addedLabels = elements.filter((el) => isLabel(el) && !before.has(el.id) && !movedSet.has(el));

  // 1. Removals: the old graphics (kept from before the apply) fade out where they were.
  let at = 0;
  removed.forEach((b, i) => {
    if (b.waypoints) {
      const path = lineOf(b);
      steps.push({
        el: b,
        effect: 'undraw',
        node: b.gfx,
        path,
        length: pathLength(b.waypoints),
        at: at + i * 60,
        dur: 300,
        ease: EASE.in,
        status: isLabel(b) ? null : t('reveal.removingConnection'),
        visit: !isLabel(b),
      });
    } else {
      steps.push({
        el: b,
        effect: 'remove',
        node: b.gfx,
        target: visualOf(b),
        at: at + i * 60,
        dur: 260,
        ease: EASE.in,
        status: isLabel(b) ? null : t('reveal.removing', { name: name(b) || t('reveal.aStep') }),
        visit: !isLabel(b),
      });
    }
  });
  if (removed.length) at += 160 + removed.length * 40;
  // 2. Moves glide together to make room.
  if (moved.length) {
    for (const m of moved) {
      steps.push({ el: m.el, effect: 'glide', target: visualOf(m.el), dx: m.dx, dy: m.dy, at, dur: 480, ease: EASE.glide });
    }
    steps.push({ el: moved[0].el, effect: 'none', at, dur: 0, status: t('reveal.makingRoom'), visit: true });
    at += 380;
  }
  // 3. Updates pulse with a halo.
  updated.forEach((el, i) => {
    const label = name(el) || t('reveal.aStep');
    steps.push({ el, effect: 'pulse', target: visualOf(el), at: at + i * 110, dur: 520, ease: EASE.out, status: t('reveal.updating', { name: label }), visit: true });
    steps.push({ el, effect: 'halo', node: haloFor(el), at: at + i * 110, dur: 640, ease: EASE.out });
  });
  if (updated.length) at += 200;
  // 4. Additions in op order: shape, then its label, then connections.
  addedContainers.forEach((el, i) =>
    steps.push({ el, effect: 'wipe', target: visualOf(el), at: at + i * 70, dur: TEMPO.wipe, ease: EASE.out, status: t('reveal.adding', { name: name(el) || t('reveal.thePool') }) }),
  );
  if (addedContainers.length) at += 260;
  const shown = new Map<string, number>();
  addedShapes.forEach((el, i) => {
    const start = at + i * 170;
    shown.set(el.id, start + TEMPO.appear.dur * 0.6);
    steps.push(appearStep(el, start, { status: t('reveal.adding', { name: name(el) || t('reveal.aStep') }), visit: true }));
  });
  const readyAt = (id: string | undefined) => (id ? shown.get(id) : undefined) ?? at;
  for (const f of [...addedFlows, ...rerouted]) {
    steps.push(drawStep(f, Math.max(0, Math.max(readyAt(f.source), readyAt(f.target)) - 40)));
  }
  for (const l of addedLabels) {
    const owner = steps.find((s) => s.el?.id === l.labelTarget && (s.effect === 'appear' || s.effect === 'draw' || s.effect === 'wipe'));
    steps.push(fadeStep(l, owner ? owner.at + owner.dur * 0.7 : at));
  }
  const k = removed.filter((b) => !isLabel(b)).length + updated.length + added.length + (moved.length ? 1 : 0);
  return finish(steps, TEMPO.capEdit(k), view);
}

// A soft ring around an updated node; mounted in the run's layer, at the node's own place.
function haloFor(el: RevealEl): Element {
  const pad = 7;
  const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  const attrs: Record<string, number | string> = {
    x: el.x - pad,
    y: el.y - pad,
    width: el.w + pad * 2,
    height: el.h + pad * 2,
    rx: el.type.endsWith('Event') ? (el.w + pad * 2) / 2 : 14,
    fill: 'none',
    stroke: '#6366f1',
    'stroke-width': 3,
  };
  for (const [key, value] of Object.entries(attrs)) rect.setAttribute(key, String(value));
  rect.style.transformBox = 'fill-box';
  rect.style.transformOrigin = 'center';
  return rect;
}

// Reduced motion: one short fade of what is new; removals and moves are instant; no cursor, no status.
export function planReduced(
  elements: RevealEl[],
  before: BeforeMap | null,
  changedIds: string[],
  generate: boolean,
  rootLayer: Element | undefined,
): Timeline {
  const steps: Step[] = [];
  if (generate) {
    if (rootLayer) steps.push({ effect: 'fade', target: rootLayer, at: 0, dur: REDUCED_FADE, ease: EASE.linear });
  } else {
    const ids = new Set(changedIds);
    for (const el of elements) {
      if (before?.has(el.id)) continue;
      if (!ids.has(el.id) && !(isLabel(el) && el.labelTarget && ids.has(el.labelTarget))) continue;
      const target = visualOf(el);
      if (target) steps.push({ effect: 'fade', target, at: 0, dur: REDUCED_FADE, ease: EASE.linear });
    }
  }
  return { steps, total: steps.length ? REDUCED_FADE : 0, cursor: null };
}
