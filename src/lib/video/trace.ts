import { ARTIFACT_TYPES } from '../graphSchema';
import type { RichGraph, RichGraphFlow } from '../richGraphSchema';
import type { El } from './types';

/**
 * The token walker behind the video. It follows sequence flows like a token would, which `computeWalk`
 * does not: parallel and inclusive splits become one group, event-based gateways wait for their first
 * event, a loop is walked once and ends with a "back to X" step, a path that meets the main path ends
 * with a "joins X" step. Pure; the same graph and choices always give the same items.
 */

export interface GraphIndex {
  graph: RichGraph;
  els: Map<string, El>;
  flowById: Map<string, RichGraphFlow>;
  seq: RichGraphFlow[];
  msg: RichGraphFlow[];
  outOf: (id: string) => RichGraphFlow[];
  intoOf: (id: string) => RichGraphFlow[];
  laneName: (id?: string) => string;
  /** Name of an element, or of a pool when the id is a (black-box) pool. */
  nameOf: (id: string) => string;
  poolOf: (el: El) => string | undefined;
  boundariesOf: (hostId: string) => El[];
}

export function indexGraph(graph: RichGraph): GraphIndex {
  const els = new Map(graph.elements.map((e) => [e.id, e]));
  const flowById = new Map(graph.flows.map((f) => [f.id, f]));
  const seq = graph.flows.filter((f) => f.kind === 'sequence');
  const msg = graph.flows.filter((f) => f.kind === 'message');
  const outs = new Map<string, RichGraphFlow[]>();
  const ins = new Map<string, RichGraphFlow[]>();
  for (const f of seq) {
    outs.set(f.from, [...(outs.get(f.from) ?? []), f]);
    ins.set(f.to, [...(ins.get(f.to) ?? []), f]);
  }
  const lanes = graph.lanes ?? [];
  const pools = graph.pools ?? [];
  return {
    graph,
    els,
    flowById,
    seq,
    msg,
    outOf: (id) => outs.get(id) ?? [],
    intoOf: (id) => ins.get(id) ?? [],
    laneName: (id) => lanes.find((l) => l.id === id)?.name ?? '',
    nameOf: (id) => els.get(id)?.name || pools.find((p) => p.id === id)?.name || id,
    poolOf: (el) => lanes.find((l) => l.id === el.laneId)?.poolId,
    boundariesOf: (hostId) =>
      graph.elements.filter((e) => e.type === 'bpmn:BoundaryEvent' && e.attachedTo === hostId),
  };
}

export interface BranchRef {
  flowId: string;
  label: string;
  targetId: string;
  targetName: string;
}

export interface BranchRun {
  items: (StepItem | ParallelItem)[];
  endFlow: string;
  ids: string[];
  /** Join gateway the branch stopped at; null when it ended on its own (end event, dead end). */
  joinId: string | null;
}

export interface StepItem {
  t: 'step';
  el: El;
  via: string[];
}
export interface DecisionItem {
  t: 'decision';
  el: El;
  via: string[];
  branches: BranchRef[];
  chosen: string;
  /** Event-based gateway: the process waits for the first of the events. */
  wait: boolean;
}
export interface ParallelItem {
  t: 'parallel';
  el: El;
  via: string[];
  branches: BranchRun[];
  join: El | null;
}
export interface MergeItem {
  t: 'merge';
  mode: 'rejoin' | 'loopback';
  target: El;
  via: string[];
}
/** A boundary event firing on its host (built by the scenarios, never by the walk). */
export interface ExceptionItem {
  t: 'exception';
  el: El;
  host: El;
  via: string[];
}
/** The token goes into a subprocess; the steps inside follow in the same list, then a `LeaveItem`. */
export interface EnterItem {
  t: 'enter';
  el: El;
  via: string[];
  /** Narrated steps inside (shown on the scene). */
  size: number;
  /** Event subprocess: the start event that triggers it and whether it interrupts its parent. */
  event?: { start: El; interrupting: boolean };
}
export interface LeaveItem {
  t: 'leave';
  el: El;
  via: string[];
}
/** A link throw event sends the token to the catch event with the same name. */
export interface JumpItem {
  t: 'jump';
  from: El;
  to: El;
  via: string[];
}
export type Item =
  | StepItem
  | DecisionItem
  | ParallelItem
  | MergeItem
  | ExceptionItem
  | EnterItem
  | LeaveItem
  | JumpItem;

/** Subprocesses are walked from the inside down to this depth; deeper ones stay one step. */
export const MAX_DEPTH = 2;
const CONTAINERS = new Set(['bpmn:SubProcess', 'bpmn:Transaction', 'bpmn:AdHocSubProcess']);
export const isContainer = (el: El) => CONTAINERS.has(el.type);

export interface TraceOpts {
  /** Gateway id to the flow the user picked. */
  choices?: Record<string, string>;
  /** Ids that end the walk with a "joins the main path" step. */
  stop?: ReadonlySet<string>;
  /** Ids already walked; meeting one ends the walk with a "back to X" step. A copy is mutated. */
  seen?: Set<string>;
  /** How many subprocesses deep the walk is (0 at the top level). */
  depth?: number;
}

/** Where the token starts inside a subprocess: its start event, else the first node nothing flows into. */
export function childStart(ix: GraphIndex, containerId: string): string | undefined {
  const kids = ix.graph.elements.filter(
    (e) =>
      e.subprocessId === containerId && isFlowNode(e) && !e.isForCompensation && !e.triggeredByEvent
  );
  const start = kids.find((e) => e.type === 'bpmn:StartEvent');
  return (start ?? kids.find((e) => ix.intoOf(e.id).length === 0))?.id;
}

const narrated = (items: Item[]) =>
  items.filter((i) => i.t === 'step' || i.t === 'decision' || i.t === 'parallel' || i.t === 'enter')
    .length;

/** The run of an event subprocess: its trigger, then its own steps (it has no incoming flow and no "leave"). */
export function traceEventSubprocess(ix: GraphIndex, sub: El): Item[] {
  const startId =
    childStart(ix, sub.id) ??
    ix.graph.elements.find((e) => e.subprocessId === sub.id && e.type === 'bpmn:StartEvent')?.id;
  const start = startId ? ix.els.get(startId) : undefined;
  if (!start) return [];
  const inner = traceScenario(ix, start.id, [], { depth: 1 });
  return [
    {
      t: 'enter',
      el: sub,
      via: [],
      size: narrated(inner),
      event: { start, interrupting: start.isInterrupting !== false },
    },
    ...inner,
  ];
}

const YES =
  /^\s*(yes|ya|y|true|ok|approved?|disetujui|setuju|lulus|passed?|valid|accepted?|diterima|complete[d]?|success(ful)?)\b/i;

export const isGateway = (el: El) => el.type.endsWith('Gateway');
export const isFlowNode = (el: El) => !ARTIFACT_TYPES[el.type] && el.type !== 'bpmn:BoundaryEvent';

/** Elements reachable from a node by sequence flows, not entering `block`. */
function reachable(ix: GraphIndex, from: string, block: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  const stack = [from];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (out.has(id) || block.has(id)) continue;
    out.add(id);
    for (const f of ix.outOf(id)) stack.push(f.to);
  }
  return out;
}

function ancestors(ix: GraphIndex, of: string): Set<string> {
  const out = new Set<string>();
  const stack = [of];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (out.has(id)) continue;
    out.add(id);
    for (const f of ix.intoOf(id)) stack.push(f.from);
  }
  return out;
}

/**
 * The branch of a decision a "happy" run takes: the yes-labelled one, else the one with the most steps
 * ahead that does not loop back. The `default` flag is never trusted: models and humans set it carelessly.
 */
export function pickBranch(ix: GraphIndex, gatewayId: string): string {
  const outs = ix.outOf(gatewayId);
  const yes = outs.find((f) => YES.test(f.label ?? ''));
  if (yes) return yes.id;
  const back = ancestors(ix, gatewayId);
  let best = outs[0];
  let bestSize = -1;
  for (const f of outs) {
    const size = reachable(ix, f.to, back).size;
    if (size > bestSize) {
      best = f;
      bestSize = size;
    }
  }
  return best.id;
}

const validChoice = (ix: GraphIndex, gw: string, flowId: string | undefined): flowId is string =>
  !!flowId && ix.outOf(gw).some((f) => f.id === flowId);

function chooseFlow(ix: GraphIndex, gw: string, choices: Record<string, string>): string {
  const wanted = choices[gw];
  return validChoice(ix, gw, wanted) ? wanted : pickBranch(ix, gw);
}

function branchRefs(ix: GraphIndex, gw: string): BranchRef[] {
  return ix.outOf(gw).map((f) => ({
    flowId: f.id,
    label: f.label ?? '',
    targetId: f.to,
    targetName: ix.nameOf(f.to),
  }));
}

const isSplit = (el: El, outs: RichGraphFlow[]) =>
  (el.type === 'bpmn:ParallelGateway' || el.type === 'bpmn:InclusiveGateway') && outs.length > 1;

/**
 * Where the arms of a split meet again: the nearest node that most arms reach, whatever its type (a parallel
 * or inclusive join, but also an exclusive merge or a task). Nodes upstream of the split never count (loops).
 */
function pickJoin(ix: GraphIndex, splitId: string): string | null {
  const upstream = ancestors(ix, splitId);
  const count = new Map<string, number>();
  const dist = new Map<string, number>();
  for (const f of ix.outOf(splitId)) {
    const seenHere = new Map<string, number>();
    let frontier = [f.to];
    for (let d = 1; frontier.length > 0; d++) {
      const next: string[] = [];
      for (const id of frontier) {
        if (upstream.has(id) || seenHere.has(id)) continue;
        seenHere.set(id, d);
        for (const o of ix.outOf(id)) next.push(o.to);
      }
      frontier = next;
    }
    for (const [id, d] of seenHere) {
      count.set(id, (count.get(id) ?? 0) + 1);
      dist.set(id, Math.max(dist.get(id) ?? 0, d));
    }
  }
  let best: string | null = null;
  for (const [id, c] of count) {
    if (c < 2) continue;
    const better =
      best === null ||
      c > count.get(best)! ||
      (c === count.get(best) && dist.get(id)! < dist.get(best)!);
    if (better) best = id;
  }
  return best;
}

/** Walks the arms of the split at `el` and finds their join. */
function walkSplit(
  ix: GraphIndex,
  el: El,
  via: string[],
  choices: Record<string, string>,
  active: ReadonlySet<string>
): ParallelItem {
  const joinId = pickJoin(ix, el.id);
  const claimed = new Set<string>();
  const branches: BranchRun[] = [];
  for (const f of ix.outOf(el.id)) {
    const run = walkBranch(ix, f.to, f.id, choices, joinId, claimed, new Set([...active, el.id]));
    run.ids.forEach((i) => claimed.add(i));
    branches.push(run);
  }
  return {
    t: 'parallel',
    el,
    via,
    branches,
    join: joinId ? (ix.els.get(joinId) ?? null) : null,
  };
}

/** One arm of a parallel or inclusive split: straight to the join, or to its own end. */
function walkBranch(
  ix: GraphIndex,
  startId: string,
  via: string,
  choices: Record<string, string>,
  joinId: string | null,
  claimed: ReadonlySet<string>,
  /** Splits being walked right now; meeting one again (a loop through it) ends the arm. */
  active: ReadonlySet<string>
): BranchRun {
  const items: BranchRun['items'] = [];
  const ids: string[] = [];
  const mine = new Set<string>();
  let cur = startId;
  let pend = [via];
  let endFlow = via;
  for (let guard = 0; guard < 40; guard++) {
    const el = ix.els.get(cur);
    if (!el) break;
    if (cur === joinId) return { items, endFlow: pend[0], ids, joinId: cur };
    // A node another arm walked, or one of this arm's own (a cycle): the arm stops there.
    if (mine.has(cur) || claimed.has(cur)) break;
    mine.add(cur);
    ids.push(cur);
    const outs = ix.outOf(cur);
    if (isSplit(el, outs)) {
      if (active.has(cur)) break;
      const nested = walkSplit(ix, el, pend, choices, active);
      items.push(nested);
      nested.branches.forEach((r) => r.ids.forEach((i) => (ids.push(i), mine.add(i))));
      if (!nested.join) return { items, endFlow, ids, joinId: null };
      endFlow = nested.branches[0].endFlow;
      pend = nested.branches.map((r) => r.endFlow);
      cur = nested.join.id;
      continue;
    }
    if (isGateway(el)) {
      // A gateway inside an arm is passed through quietly on the branch a happy run takes.
      const next = outs.length > 1 ? ix.flowById.get(chooseFlow(ix, cur, choices))! : outs[0];
      if (!next) break;
      endFlow = next.id;
      pend = [...pend, next.id];
      cur = next.to;
      continue;
    }
    items.push({ t: 'step', el, via: pend });
    if (el.type === 'bpmn:EndEvent' || outs.length === 0)
      return { items, endFlow, ids, joinId: null };
    endFlow = outs[0].id;
    pend = [outs[0].id];
    cur = outs[0].to;
  }
  return { items, endFlow, ids, joinId: null };
}

/** Walks from `startId`; `via` are the flows already taken to get there. */
export function traceScenario(
  ix: GraphIndex,
  startId: string,
  via: string[],
  opts: TraceOpts = {}
): Item[] {
  const choices = opts.choices ?? {};
  const stop = opts.stop ?? new Set<string>();
  const seen = opts.seen ?? new Set<string>();
  const items: Item[] = [];
  let cur = startId;
  let pend = [...via];
  for (let guard = 0; guard < 120; guard++) {
    const el = ix.els.get(cur);
    if (!el) break;
    if (stop.has(cur)) {
      items.push({ t: 'merge', mode: 'rejoin', target: el, via: pend });
      break;
    }
    if (seen.has(cur)) {
      items.push({ t: 'merge', mode: 'loopback', target: el, via: pend });
      break;
    }
    const outs = ix.outOf(cur);

    if (isSplit(el, outs)) {
      const par = walkSplit(ix, el, pend, choices, new Set());
      items.push(par);
      seen.add(cur);
      for (const r of par.branches) r.ids.forEach((i) => seen.add(i));
      if (!par.join) break;
      // The join itself is walked next: a merge gateway narrates nothing, a task is a step.
      pend = par.branches.map((r) => r.endFlow);
      cur = par.join.id;
      continue;
    }

    if (isGateway(el) && outs.length <= 1) {
      // A merge (or a gateway with nowhere to go): nothing to narrate.
      seen.add(cur);
      if (!outs[0]) break;
      pend = [...pend, outs[0].id];
      cur = outs[0].to;
      continue;
    }

    if (isGateway(el)) {
      const chosen = chooseFlow(ix, cur, choices);
      items.push({
        t: 'decision',
        el,
        via: pend,
        branches: branchRefs(ix, cur),
        chosen,
        wait: el.type === 'bpmn:EventBasedGateway',
      });
      seen.add(cur);
      pend = [chosen];
      cur = ix.flowById.get(chosen)!.to;
      continue;
    }

    const depth = opts.depth ?? 0;
    const first =
      isContainer(el) && !el.triggeredByEvent && depth < MAX_DEPTH
        ? childStart(ix, el.id)
        : undefined;
    if (first) {
      seen.add(cur);
      const inner = traceScenario(ix, first, [], { choices, seen, depth: depth + 1 });
      items.push({ t: 'enter', el, via: pend, size: narrated(inner) }, ...inner, {
        t: 'leave',
        el,
        via: [],
      });
      if (!outs[0]) break;
      pend = [outs[0].id];
      cur = outs[0].to;
      continue;
    }

    const target = linkTarget(ix, el);
    if (target) {
      items.push({ t: 'jump', from: el, to: target, via: pend });
      seen.add(cur);
      if (seen.has(target.id)) {
        items.push({ t: 'merge', mode: 'loopback', target, via: [] });
        break;
      }
      seen.add(target.id);
      const next = ix.outOf(target.id)[0];
      if (!next) break;
      pend = [next.id];
      cur = next.to;
      continue;
    }

    items.push({ t: 'step', el, via: pend });
    seen.add(cur);
    if (el.type === 'bpmn:EndEvent' || outs.length === 0) break;
    pend = [outs[0].id];
    cur = outs[0].to;
  }
  return items;
}

/** The catch event a link throw event jumps to (same link name, same scope). */
export function linkTarget(ix: GraphIndex, el: El): El | undefined {
  if (el.type !== 'bpmn:IntermediateThrowEvent' || el.eventDefinition !== 'link' || !el.linkName)
    return undefined;
  return ix.graph.elements.find(
    (e) =>
      e.type === 'bpmn:IntermediateCatchEvent' &&
      e.eventDefinition === 'link' &&
      e.linkName === el.linkName &&
      e.subprocessId === el.subprocessId
  );
}

/** Ids a list of items lights up (for "what is left after this point"). */
export function idsOf(item: Item): string[] {
  switch (item.t) {
    case 'parallel':
      return [
        item.el.id,
        ...item.branches.flatMap((b) => b.ids),
        ...(item.join ? [item.join.id] : []),
      ];
    case 'merge':
      return [];
    case 'exception':
      return [item.el.id, item.host.id];
    case 'jump':
      return [item.from.id, item.to.id];
    default:
      return [item.el.id];
  }
}

/** Every flow a list of items walked. */
export function flowsOf(item: Item): string[] {
  if (item.t === 'parallel')
    return [...item.via, ...item.branches.flatMap((b) => b.items.flatMap((x) => x.via))];
  return item.via;
}
