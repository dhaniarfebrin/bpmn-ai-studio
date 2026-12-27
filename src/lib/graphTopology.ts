import type { RichGraph, RichGraphElement, RichGraphFlow } from './richGraphSchema';

/**
 * The one home for facts about a diagram's shape: the flow index, which flows are sequence flows,
 * gateway kinds, where a walk starts and how deep an element is nested. Pure. The video trace and
 * the requirements journey are built on it; the older walkers move here one commit each (FUTURE.md).
 */

type El = RichGraphElement;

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

/**
 * A flow with no `kind` counts as a sequence flow (raw fixtures; the schema defaults it). Note: `indexGraph`
 * above is stricter and only indexes `kind === 'sequence'`, kept as moved from the video trace; a parsed
 * graph always has a kind.
 */
export const isSequenceFlow = (f: RichGraphFlow) => (f.kind ?? 'sequence') === 'sequence';

/** Gateways whose outgoing flows are alternatives (pick one). */
export const DECISION_GATEWAYS: ReadonlySet<string> = new Set([
  'bpmn:ExclusiveGateway',
  'bpmn:InclusiveGateway',
  'bpmn:ComplexGateway',
  'bpmn:EventBasedGateway',
]);
export const ALL_GATEWAYS: ReadonlySet<string> = new Set([
  ...DECISION_GATEWAYS,
  'bpmn:ParallelGateway',
]);

/** Subprocess nesting of an element (0 at the top level). */
export function depthOf(ix: GraphIndex, el: El): number {
  let depth = 0;
  const seen = new Set<string>();
  for (let p = el.subprocessId; p && !seen.has(p); p = ix.els.get(p)?.subprocessId) {
    seen.add(p);
    depth += 1;
  }
  return depth;
}

/** The element a boundary event is attached to; any other element is its own host. */
export const hostOf = (ix: GraphIndex, el: El): El =>
  (el.type === 'bpmn:BoundaryEvent' && el.attachedTo ? ix.els.get(el.attachedTo) : undefined) ?? el;

/** Start events of the main flow (top level, not an event subprocess trigger); plain starts come first. */
export const topLevelStarts = (ix: GraphIndex): El[] =>
  ix.graph.elements
    .filter((e) => e.type === 'bpmn:StartEvent' && !e.subprocessId && !e.triggeredByEvent)
    .sort((a, b) => Number(!!a.eventDefinition) - Number(!!b.eventDefinition));

const YES =
  /^\s*(yes|ya|y|true|ok|approved?|disetujui|setuju|lulus|passed?|valid|accepted?|diterima|complete[d]?|success(ful)?)\b/i;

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

export function ancestors(ix: GraphIndex, of: string): Set<string> {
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
  if (outs.length === 0) return '';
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

/**
 * Activities and gateways with no incoming sequence flow although their own scope (the same subprocess, else the same
 * pool) has a start event, so the process never reaches them. Event subprocesses, compensation handlers and the
 * children of an ad-hoc subprocess start without one by design.
 */
export function stepsNeverReached(graph: RichGraph): string[] {
  const ix = indexGraph(graph);
  const targets = new Set(graph.flows.filter(isSequenceFlow).map((f) => f.to));
  const scopeOf = (el: El) => el.subprocessId ?? ix.poolOf(el) ?? '';
  const started = new Set(graph.elements.filter((e) => e.type === 'bpmn:StartEvent').map(scopeOf));
  return graph.elements
    .filter(
      (e) =>
        /(Task|SubProcess|Transaction|CallActivity|Gateway)$/.test(e.type) &&
        !targets.has(e.id) &&
        started.has(scopeOf(e)) &&
        !e.triggeredByEvent &&
        !e.isForCompensation &&
        ix.els.get(e.subprocessId ?? '')?.type !== 'bpmn:AdHocSubProcess',
    )
    .map((e) => e.id);
}

/** Activities and events with several outgoing sequence flows: BPMN runs all of them at once, with no gateway to say so. */
export function stepsSplitting(graph: RichGraph): string[] {
  const { outOf } = indexGraph(graph);
  return graph.elements.filter((e) => !e.type.endsWith('Gateway') && outOf(e.id).length > 1).map((e) => e.id);
}
