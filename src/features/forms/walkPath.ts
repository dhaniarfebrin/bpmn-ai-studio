import { isFilled, matches, visibleValues } from '@/lib/forms/formConditions';
import type { FormValue, FormValues } from '@/lib/forms/formConditions';
import type { Cond, Field, FormSpec } from '@/lib/forms/formSpec';
import { ALL_GATEWAYS, depthOf, isSequenceFlow } from '@/lib/graphTopology';
import type { RichGraph, RichGraphElement, RichGraphFlow } from '@/lib/richGraphSchema';
import {
  childStart,
  indexGraph,
  isContainer,
  isFlowNode,
  linkTarget,
  MAX_DEPTH,
  pickBranch,
  type GraphIndex,
} from '@/lib/video/trace';
import { sampleValues } from '@/lib/forms/walkSample';

/**
 * The walkthrough as data: the steps of the process in flow order for the values entered so far. Pure; the UI only
 * shows it. A step is the start, a User Task (with its form), a decision, an automatic step or an end. A decision
 * follows the values: a flow condition the app can read (`amount > 5000`), else a yes/no or choice field of an
 * earlier form, else the first branch. The presenter can always pick another branch.
 */

export type WalkKind = 'start' | 'form' | 'decision' | 'auto' | 'end';
export type DecisionReason = 'manual' | 'condition' | 'field' | 'default';

export interface WalkBranch {
  flowId: string;
  label: string;
  targetId: string;
  targetName: string;
}

export interface WalkDecision {
  branches: WalkBranch[];
  /** Id of the flow taken. */
  chosen: string;
  reason: DecisionReason;
  /** `field`: the form field the choice follows. */
  field?: { taskId: string; key: string; label: string; value: FormValue };
}

export interface WalkBoundary {
  id: string;
  name: string;
  eventDefinition?: string;
  /** Interrupting: taking it drops the host's normal way on. */
  interrupting: boolean;
  /** The presenter took it: the walk follows this event. */
  taken: boolean;
}

export interface WalkStep {
  /** Element id: the key of the highlight on the canvas, and of a form when `kind` is `form`. */
  id: string;
  kind: WalkKind;
  name: string;
  type: string;
  laneId?: string;
  /** Pool of the lane; shown when the diagram has more than one. */
  poolId?: string;
  /** The boundary events a reader can take on this step, when it has any. */
  boundaries?: WalkBoundary[];
  /** Flow taken to get here. */
  viaFlowId?: string;
  /**
   * Every flow walked to get here; the canvas marks them as walked. The flow above, every flow into a join that waited
   * for its branches, and the flows through the splits and merges before the step, which are not steps themselves.
   */
  flowIds: string[];
  decision?: WalkDecision;
}

export interface WalkInput {
  graph: RichGraph;
  forms: Readonly<Record<string, FormSpec>>;
  /** Values the presenter changed, by task id: they win over the sample data. */
  edits?: Readonly<Record<string, FormValues>>;
  /** Branch the presenter picked, by gateway id (a flow id). */
  choices?: Readonly<Record<string, string>>;
  /** Boundary event the presenter took, by host id (a boundary event id). */
  exceptions?: Readonly<Record<string, string>>;
  /** Anchor of the sample dates. */
  today?: Date;
}

export interface WalkResult {
  steps: WalkStep[];
  /** Values shown in each form step, by task id: sample data, then edits, display fields filled from the data so far. */
  values: Record<string, FormValues>;
  /** Sample data alone, by task id: what an edit is compared with. */
  samples: Record<string, FormValues>;
  /** Flow nodes the walk never reached: untaken branches and boundary events, pools nothing led to. */
  unwalked: { id: string; name: string; type: string }[];
  /** The walk stopped because the last step's flow goes back to a step already walked (a loop). `steps` is unchanged. */
  loopBack?: { id: string; name: string; flow: string };
}

export const MAX_STEPS = 200;

const isInput = (f: Field) => !['section', 'divider', 'info', 'display'].includes(f.kind);

// ---------- Conditions the app can read ----------

const COMPARE_OP: Record<string, Cond['op']> = {
  '==': 'eq',
  '=': 'eq',
  '!=': 'neq',
  '>': 'gt',
  '>=': 'gte',
  '<': 'lt',
  '<=': 'lte',
};
const ATOM_RE = /^([A-Za-z_][\w.]*)\s*(==|!=|>=|<=|=|>|<)\s*(.+)$/;
const KEY_ONLY_RE = /^(!?)\s*([A-Za-z_][\w.]*)$/;

function literal(text: string): string | number | boolean | undefined {
  const t = text.trim();
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  const quoted = /^(['"])(.*)\1$/.exec(t);
  return quoted ? quoted[2] : undefined;
}

function atom(text: string, data: FormValues): boolean | undefined {
  const t = text
    .trim()
    .replace(/^\((.*)\)$/, '$1')
    .trim();
  const cmp = ATOM_RE.exec(t);
  if (cmp) {
    const value = literal(cmp[3]);
    if (value === undefined || !isFilled(data[cmp[1]])) return undefined;
    return matches({ field: cmp[1], op: COMPARE_OP[cmp[2]], value }, data);
  }
  const bare = KEY_ONLY_RE.exec(t);
  if (bare && typeof data[bare[2]] === 'boolean')
    return (data[bare[2]] === true) !== (bare[1] === '!');
  return undefined;
}

/**
 * True or false for a condition written as `key op literal`, joined by `&&`/`||` (or `and`/`or`), with an optional
 * `${...}` wrapper. Undefined when any part is not of that shape or reads a value nobody has entered.
 */
export function evalCondition(text: string, data: FormValues): boolean | undefined {
  const body = text
    .trim()
    .replace(/^[$#]\{([\s\S]*)\}$/, '$1')
    .replace(/^=/, '');
  if (body.trim() === '') return undefined;
  let any = false;
  for (const part of body.split(/\s*(?:\|\||\bor\b)\s*/i)) {
    let all = true;
    for (const piece of part.split(/\s*(?:&&|\band\b)\s*/i)) {
      const v = atom(piece, data);
      if (v === undefined) return undefined;
      if (!v) all = false;
    }
    if (all) any = true;
  }
  return any;
}

// ---------- Picking a branch ----------

const YES_RE =
  /^(yes|ya|y|true|approved?|approve|disetujui|setuju|accepted?|ok|valid|pass|lolos)\b/i;
const NO_RE =
  /^(no|tidak|tak|false|rejected?|reject|ditolak|tolak|declined?|invalid|fail|gagal)\b/i;
const WORD_RE = /[\p{L}\p{N}]{3,}/gu;
const words = (text: string) => new Set((text.toLowerCase().match(WORD_RE) ?? []) as string[]);

interface RecentForm {
  taskId: string;
  form: FormSpec;
  values: FormValues;
}

const norm = (s: string) => s.trim().toLowerCase();

/** The branch a field's value points at, for yes/no fields and for choices whose option text is a branch label. */
function branchFor(field: Field, value: FormValue, branches: WalkBranch[]): WalkBranch | undefined {
  if (field.kind === 'boolean' && typeof value === 'boolean') {
    const yes = branches.filter((b) => YES_RE.test(b.label.trim()));
    const no = branches.filter((b) => NO_RE.test(b.label.trim()));
    if (yes.length === 1 && no.length === 1) return value ? yes[0] : no[0];
    return undefined;
  }
  if ((field.kind === 'select' || field.kind === 'radio') && typeof value === 'string') {
    const option = field.options?.find((o) => o.value === value);
    const names = [value, option?.label].filter((x): x is string => !!x).map(norm);
    return branches.find((b) => names.includes(norm(b.label)));
  }
  return undefined;
}

interface Choice {
  flowId: string;
  reason: DecisionReason;
  field?: WalkDecision['field'];
}

function chooseBranch(
  ix: GraphIndex,
  gateway: RichGraphElement,
  flows: RichGraphFlow[],
  branches: WalkBranch[],
  data: FormValues,
  recent: readonly RecentForm[],
  used: Set<string>,
  manual: string | undefined
): Choice {
  // The automatic pick runs first even when the presenter overrides it, so the field it would have read stays
  // spent here and a later gateway does not read the same answer again.
  const auto = autoBranch(ix, gateway, flows, branches, data, recent, used);
  if (manual && flows.some((f) => f.id === manual)) return { flowId: manual, reason: 'manual' };
  return auto;
}

function autoBranch(
  ix: GraphIndex,
  gateway: RichGraphElement,
  flows: RichGraphFlow[],
  branches: WalkBranch[],
  data: FormValues,
  recent: readonly RecentForm[],
  used: Set<string>
): Choice {
  // 1. A condition on the flows that the app can read.
  let readable = false;
  let hit: string | undefined;
  for (const f of flows) {
    if (f.default || !f.condition) continue;
    const v = evalCondition(f.condition, data);
    if (v === undefined) continue;
    readable = true;
    if (v && hit === undefined) hit = f.id;
  }
  if (readable) {
    const fallback = flows.find((f) => f.default)?.id ?? flows[0].id;
    return { flowId: hit ?? fallback, reason: 'condition' };
  }

  // 2. A yes/no or choice field of a form before the gateway: the best name match first, then the nearest form.
  const asked = words(gateway.name);
  const candidates: {
    score: number;
    near: number;
    form: RecentForm;
    field: Field;
    branch: WalkBranch;
  }[] = [];
  recent.forEach((r, near) => {
    for (const field of r.form.fields) {
      if (!isInput(field) || used.has(`${r.taskId}:${field.key}`)) continue;
      const branch = branchFor(field, r.values[field.key], branches);
      if (!branch) continue;
      const score = [
        ...words(`${field.label} ${field.key.replace(/([a-z0-9])([A-Z])/g, '$1 $2')}`),
      ].filter((w) => asked.has(w)).length;
      candidates.push({ score, near, form: r, field, branch });
    }
  });
  candidates.sort((a, b) => b.score - a.score || a.near - b.near);
  const best = candidates[0];
  if (best) {
    used.add(`${best.form.taskId}:${best.field.key}`);
    return {
      flowId: best.branch.flowId,
      reason: 'field',
      field: {
        taskId: best.form.taskId,
        key: best.field.key,
        label: best.field.label,
        value: best.form.values[best.field.key],
      },
    };
  }

  // 3. Nothing to read: the happy-path branch, the same one the video takes.
  return { flowId: pickBranch(ix, gateway.id), reason: 'default' };
}

/** A choice shown to a reader by its label, not its stored value. Anything else stays as it is. */
function optionLabels(source: FormSpec | undefined, key: string, value: FormValue): FormValue {
  const options = source?.fields.find((f) => f.key === key)?.options;
  if (!options) return value;
  const label = (v: string) => options.find((o) => o.value === v)?.label ?? v;
  if (typeof value === 'string') return label(value);
  return Array.isArray(value) ? value.map(label) : value;
}

// ---------- The walk ----------

export function computeWalk(input: WalkInput): WalkResult {
  const { graph, forms, edits = {}, choices = {}, exceptions = {}, today = new Date() } = input;
  const els = new Map<string, RichGraphElement>(graph.elements.map((e) => [e.id, e]));
  const out = new Map<string, RichGraphFlow[]>();
  const into = new Map<string, RichGraphFlow[]>();
  for (const f of graph.flows) {
    if (!isSequenceFlow(f) || !els.has(f.from) || !els.has(f.to)) continue;
    (out.get(f.from) ?? out.set(f.from, []).get(f.from)!).push(f);
    (into.get(f.to) ?? into.set(f.to, []).get(f.to)!).push(f);
  }

  const ix = indexGraph(graph);
  const topLevel = (e: RichGraphElement) => !e.subprocessId && !e.triggeredByEvent;
  const first =
    graph.elements.find((e) => e.type === 'bpmn:StartEvent' && topLevel(e)) ??
    graph.elements.find(
      (e) =>
        topLevel(e) && !into.has(e.id) && e.type !== 'bpmn:BoundaryEvent' && !ALL_GATEWAYS.has(e.type)
    );
  const result: WalkResult = { steps: [], values: {}, samples: {}, unwalked: [] };
  if (!first) return result;

  const visited = new Set<string>();
  const used = new Set<string>();
  const recent: RecentForm[] = [];
  let data: FormValues = {};
  const queue: { id: string; via?: string }[] = [{ id: first.id }];
  let deferred = 0;
  // By element: the flows walked to reach it, those through the gateways that are not steps included.
  const reached = new Map<string, Set<string>>();
  // Subprocesses whose way out has been queued (by their first inner end).
  const left = new Set<string>();
  // Hosts whose interrupting boundary event was taken: nothing goes on from them but the event.
  const interrupted = new Set<string>();
  const poolsReached = new Set<string>();
  // A pool nothing led to starts a new pass at its plain start events, one pool at a time.
  const plainStart = (e: RichGraphElement) =>
    e.type === 'bpmn:StartEvent' && topLevel(e) && !e.eventDefinition && !visited.has(e.id);
  const seed = () => {
    const next = graph.elements.find((e) => {
      const pool = ix.poolOf(e);
      return plainStart(e) && !!pool && !poolsReached.has(pool);
    });
    const pool = next && ix.poolOf(next);
    if (!pool) return false;
    poolsReached.add(pool);
    graph.elements
      .filter((e) => plainStart(e) && ix.poolOf(e) === pool)
      .forEach((e) => queue.push({ id: e.id }));
    return true;
  };
  // Boundary events a reader can take: not compensation or cancel, and only with a way on.
  const offeredOf = (host: RichGraphElement) =>
    ix
      .boundariesOf(host.id)
      .filter(
        (b) =>
          b.eventDefinition !== 'compensate' &&
          b.eventDefinition !== 'cancel' &&
          (out.get(b.id)?.length ?? 0) > 0
      );

  // The first flow that led back to a visited element; it counts as a loop only when the walk ends on its source.
  let loopCandidate: WalkResult['loopBack'];
  while (result.steps.length < MAX_STEPS) {
    if (queue.length === 0 && !seed()) break;
    const item = queue.shift()!;
    const el = els.get(item.id)!;
    if (visited.has(el.id)) {
      if (item.via && !loopCandidate) loopCandidate = { id: el.id, name: el.name, flow: item.via };
      continue;
    }
    const incoming = into.get(el.id) ?? [];
    const offered = offeredOf(el);
    const taken = offered.find((b) => b.id === exceptions[el.id]);
    if (taken && taken.cancelActivity !== false) interrupted.add(el.id);
    const outgoing = interrupted.has(el.id) ? [] : (out.get(el.id) ?? []);

    // A parallel or inclusive join waits for the branches that lead to it.
    const join =
      (el.type === 'bpmn:ParallelGateway' || el.type === 'bpmn:InclusiveGateway') &&
      incoming.length > 1;
    if (join && deferred < queue.length && incoming.some((f) => !visited.has(f.from))) {
      queue.push(item);
      deferred++;
      continue;
    }
    deferred = 0;
    visited.add(el.id);
    const pool = ix.poolOf(el);
    if (pool) poolsReached.add(pool);

    const here = reached.get(el.id) ?? new Set<string>();
    // `through`: this element is not a step, so the flows that led to it go on to what follows.
    const enqueue = (flows: RichGraphFlow[], through = false) =>
      flows.forEach((f) => {
        const set = reached.get(f.to) ?? reached.set(f.to, new Set()).get(f.to)!;
        set.add(f.id);
        if (through) here.forEach((id) => set.add(id));
        queue.push({ id: f.to, via: f.id });
      });
    const base = {
      id: el.id,
      name: el.name,
      type: el.type,
      laneId: el.laneId,
      poolId: pool,
      boundaries: offered.length
        ? offered.map<WalkBoundary>((b) => ({
            id: b.id,
            name: b.name,
            eventDefinition: b.eventDefinition,
            interrupting: b.cancelActivity !== false,
            taken: b.id === taken?.id,
          }))
        : undefined,
      viaFlowId: item.via,
      flowIds: [...here],
    };
    // After a step: the boundary event the presenter took, and the messages it sends to another pool.
    const handOver = () => {
      if (taken) {
        const set = reached.get(taken.id) ?? reached.set(taken.id, new Set()).get(taken.id)!;
        here.forEach((id) => set.add(id));
        queue.push({ id: taken.id });
      }
      for (const m of ix.msg) {
        const target = m.from === el.id ? els.get(m.to) : undefined;
        if (!target || !isFlowNode(target)) continue;
        const set = reached.get(target.id) ?? reached.set(target.id, new Set()).get(target.id)!;
        set.add(m.id);
        queue.push({ id: target.id, via: m.id });
      }
    };

    if (ALL_GATEWAYS.has(el.type)) {
      if (outgoing.length >= 2 && el.type !== 'bpmn:ParallelGateway') {
        const branches = outgoing.map<WalkBranch>((f) => ({
          flowId: f.id,
          label: f.label ?? f.condition ?? '',
          targetId: f.to,
          targetName: els.get(f.to)?.name ?? f.to,
        }));
        const choice = chooseBranch(ix, el, outgoing, branches, data, recent, used, choices[el.id]);
        result.steps.push({
          ...base,
          kind: 'decision',
          decision: { branches, chosen: choice.flowId, reason: choice.reason, field: choice.field },
        });
        enqueue(outgoing.filter((f) => f.id === choice.flowId));
      } else {
        // A merge, or a parallel split: not a step, the walk goes on through it.
        enqueue(outgoing, true);
      }
      continue;
    }

    if (el.type === 'bpmn:UserTask') {
      result.steps.push({ ...base, kind: 'form' });
      const form = forms[el.id];
      if (form) {
        const scope: FormValues = { ...data };
        for (const f of form.fields) {
          const from =
            f.kind === 'display' && f.sourceTaskId ? result.values[f.sourceTaskId] : undefined;
          if (from && from[f.key] !== undefined)
            scope[f.key] = optionLabels(forms[f.sourceTaskId!], f.key, from[f.key]);
        }
        const sample = sampleValues(form, scope, today);
        const values: FormValues = { ...sample, ...edits[el.id] };
        for (const f of form.fields) if (f.kind === 'display') values[f.key] = sample[f.key];
        result.samples[el.id] = sample;
        result.values[el.id] = values;
        const visible = visibleValues(form.fields, values);
        recent.unshift({ taskId: el.id, form, values: visible });
        const collected: FormValues = {};
        for (const f of form.fields)
          if (isInput(f) && f.key in visible) collected[f.key] = visible[f.key];
        data = { ...data, ...collected };
      }
      enqueue(outgoing);
      handOver();
      continue;
    }

    // A subprocess is walked from the inside: its container, then its inner start, on to the flows after it.
    // A subprocess an interrupting boundary event was taken on is cut short: it is not entered.
    const inner = isContainer(el) && !el.triggeredByEvent && !interrupted.has(el.id) && depthOf(ix, el) < MAX_DEPTH;
    const innerStart = inner ? childStart(ix, el.id) : undefined;
    if (innerStart) {
      result.steps.push({ ...base, kind: 'auto' });
      const set = reached.get(innerStart) ?? reached.set(innerStart, new Set()).get(innerStart)!;
      here.forEach((id) => set.add(id));
      queue.push({ id: innerStart });
      handOver();
      continue;
    }

    // A link throw event jumps to its catch event, which has no flow into it.
    if (el.type === 'bpmn:IntermediateThrowEvent') {
      const catchEl = linkTarget(ix, el);
      if (catchEl) {
        result.steps.push({ ...base, kind: 'auto' });
        const set = reached.get(catchEl.id) ?? reached.set(catchEl.id, new Set()).get(catchEl.id)!;
        here.forEach((id) => set.add(id));
        queue.push({ id: catchEl.id });
        handOver();
        continue;
      }
    }

    // The start and end of a subprocess are not the start and end of the process.
    const kind: WalkKind = el.subprocessId
      ? 'auto'
      : el.type === 'bpmn:StartEvent'
        ? 'start'
        : el.type === 'bpmn:EndEvent'
          ? 'end'
          : 'auto';
    result.steps.push({ ...base, kind });
    enqueue(outgoing);
    handOver();
    // A terminate end stops what is still queued in its scope (its subprocess, else its pool, nested ones included); steps walked stay.
    if (el.type === 'bpmn:EndEvent' && el.eventDefinition === 'terminate') {
      const inScope = (e: RichGraphElement) => {
        if (!el.subprocessId) return ix.poolOf(e) === pool;
        const seen = new Set<string>();
        for (let p = e.subprocessId; p && !seen.has(p); p = els.get(p)?.subprocessId) {
          if (p === el.subprocessId) return true;
          seen.add(p);
        }
        return false;
      };
      queue.splice(0, queue.length, ...queue.filter((q) => !inScope(els.get(q.id)!)));
    }
    if (
      el.subprocessId &&
      el.type === 'bpmn:EndEvent' &&
      !left.has(el.subprocessId) &&
      !interrupted.has(el.subprocessId)
    ) {
      left.add(el.subprocessId);
      enqueue(out.get(el.subprocessId) ?? []);
    }
  }

  const lastId = result.steps.at(-1)?.id;
  if (loopCandidate && lastId !== undefined && graph.flows.some((f) => f.id === loopCandidate!.flow && f.from === lastId)) {
    result.loopBack = loopCandidate;
  }

  // Inner nodes of a container count only when the walk entered it; gateways are routing, not steps.
  result.unwalked = graph.elements
    .filter(
      (e) =>
        !visited.has(e.id) &&
        (isFlowNode(e) || e.type === 'bpmn:BoundaryEvent') &&
        !ALL_GATEWAYS.has(e.type) &&
        !e.isForCompensation &&
        !e.triggeredByEvent &&
        (!e.subprocessId || (visited.has(e.subprocessId) && !els.get(e.subprocessId)?.triggeredByEvent))
    )
    .map((e) => ({ id: e.id, name: e.name, type: e.type }));
  return result;
}

/** What a presenter changed in a form: the values that differ from the sample. Display fields are never kept. */
export function editsFrom(form: FormSpec, values: FormValues, sample: FormValues): FormValues {
  const same = (a: FormValue, b: FormValue) =>
    Array.isArray(a) && Array.isArray(b) ? a.join('\u0000') === b.join('\u0000') : a === b;
  const out: FormValues = {};
  for (const f of form.fields) {
    if (f.kind === 'display' || !isInput(f)) continue;
    const v = values[f.key];
    if (!same(v, sample[f.key])) out[f.key] = v;
  }
  return out;
}

export interface CollectedRow {
  taskId: string;
  key: string;
  label: string;
  value: FormValue;
}

/** The data the walk collected, for the end screen: the visible input fields of the forms on the path, last value per key. */
export function collectedRows(
  steps: readonly WalkStep[],
  forms: Readonly<Record<string, FormSpec>>,
  values: Readonly<Record<string, FormValues>>
): CollectedRow[] {
  const byKey = new Map<string, CollectedRow>();
  for (const s of steps) {
    const form = forms[s.id];
    const v = values[s.id];
    if (s.kind !== 'form' || !form || !v) continue;
    const visible = visibleValues(form.fields, v);
    for (const f of form.fields)
      if (isInput(f) && isFilled(visible[f.key]))
        byKey.set(f.key, { taskId: s.id, key: f.key, label: f.label, value: visible[f.key] });
  }
  return [...byKey.values()];
}
