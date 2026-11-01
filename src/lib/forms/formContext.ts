import { PLACEHOLDER } from '../enginePlaceholders';
import type { RichGraph, RichGraphElement, RichGraphFlow } from '../richGraphSchema';

/**
 * Context of every User Task, built from the diagram by code (never by the model): flow order,
 * the User Tasks before it, the decision gateways after it, and a hash that tells when that
 * context changed. The outline is a compact text block, the first block of the user message, so
 * its bytes stay the same across generate and regenerate calls (prefix cache).
 */

export interface GatewayBranch {
  label: string;
  /** Element id the branch leads to. */
  target: string;
}

export interface GatewayRef {
  id: string;
  name: string;
  branches: GatewayBranch[];
}

export interface TaskContext {
  /** 1-based position in flow order; the outline calls it `T<index>`. */
  index: number;
  id: string;
  name: string;
  description?: string;
  lane?: string;
  role?: string;
  pool?: string;
  assignee?: string;
  inputs?: string[];
  outputs?: string[];
  loop?: string;
  /** Boundary events attached to the task, as `timer "name"`. */
  boundary: string[];
  /** User Tasks before this one, nearest first, at most two levels back (what the outline shows). */
  upstream: string[];
  /** Every User Task that can come before this one, nearest first (what a `display` field may read). */
  ancestors: string[];
  /** User Tasks reached directly by an outgoing flow. */
  next: string[];
  /** Decision gateways right after the task (a chain of gateways counts as one hop). */
  gateways: GatewayRef[];
}

export interface FormContext {
  lang: string;
  /** User Task ids in flow order. */
  taskIds: string[];
  tasks: TaskContext[];
  byId: ReadonlyMap<string, TaskContext>;
  upstream: Readonly<Record<string, readonly string[]>>;
  ancestors: Readonly<Record<string, readonly string[]>>;
  /** Tasks followed by an exclusive, inclusive or complex gateway. */
  gatewayTasks: ReadonlySet<string>;
  /** Hash of each task's own context plus its neighbours. */
  hashes: Readonly<Record<string, string>>;
  /**
   * The hash an earlier version wrote, which read an engine placeholder condition as a branch label.
   * Only `staleTaskIds` reads it, so a form stored with that hash is not flagged.
   */
  legacyHashes: Readonly<Record<string, string>>;
  /** The static block of the user message: process header and every User Task. */
  outline: string;
}

export interface ContextOptions {
  /** Language of the labels, named in the outline. Default `en`. */
  lang?: string;
}

const DECISION_GATEWAYS = new Set([
  'bpmn:ExclusiveGateway',
  'bpmn:InclusiveGateway',
  'bpmn:ComplexGateway',
]);
const USER_TASK = 'bpmn:UserTask';
const UPSTREAM_DEPTH = 2;
const RECENT_REQUESTS = 3;

const LANG_RE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;
/** Same shape as an XML NCName, minus its rarer characters, and bounded. */
const SAFE_ID_RE = /^[\p{L}_][\p{L}\p{N}_.-]{0,199}$/u;

const PLACEHOLDER_CONDITIONS = new Set<string>([PLACEHOLDER.c7.condition, PLACEHOLDER.c8.condition]);

/** A branch condition the app filled in so an engine diagram can deploy; the process itself does not say it. */
const isPlaceholderCondition = (condition: string | undefined) =>
  condition !== undefined && PLACEHOLDER_CONDITIONS.has(condition);

const isSequence = (f: RichGraphFlow) => (f.kind ?? 'sequence') === 'sequence';

/**
 * One line of diagram text for the outline: whitespace collapsed, quotes softened, square brackets
 * turned into parentheses so a name or documentation cannot imitate a block tag such as
 * `[REQ]`, `[WRITE]` or `[KEEP]`, clipped.
 */
export function oneLine(text: string | undefined, max: number): string {
  const s = (text ?? '')
    .replace(/\s+/g, ' ')
    .replace(/"/g, "'")
    .replace(/\[/g, '(')
    .replace(/\]/g, ')')
    .trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

/** FNV-1a, 32 bit, as 8 hex digits. Not a security hash: it only detects change. */
function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function buildFormContext(graph: RichGraph, opts: ContextOptions = {}): FormContext {
  const lang = opts.lang && LANG_RE.test(opts.lang) ? opts.lang : 'en';
  const els = new Map<string, RichGraphElement>(graph.elements.map((e) => [e.id, e]));
  const out = new Map<string, RichGraphFlow[]>();
  const inn = new Map<string, RichGraphFlow[]>();
  for (const f of graph.flows) {
    if (!isSequence(f) || !els.has(f.from) || !els.has(f.to)) continue;
    (out.get(f.from) ?? out.set(f.from, []).get(f.from)!).push(f);
    (inn.get(f.to) ?? inn.set(f.to, []).get(f.to)!).push(f);
  }
  const boundaries = new Map<string, RichGraphElement[]>();
  for (const e of graph.elements)
    if (e.type === 'bpmn:BoundaryEvent' && e.attachedTo && els.has(e.attachedTo))
      (boundaries.get(e.attachedTo) ?? boundaries.set(e.attachedTo, []).get(e.attachedTo)!).push(e);

  // Flow order: breadth first from the start events; boundary events follow their task.
  const order: string[] = [];
  const seen = new Set<string>();
  const queue = graph.elements.filter((e) => e.type === 'bpmn:StartEvent').map((e) => e.id);
  while (queue.length) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    order.push(id);
    for (const f of out.get(id) ?? []) queue.push(f.to);
    for (const b of boundaries.get(id) ?? []) queue.push(b.id);
  }
  // User Tasks nothing reaches (a diagram without a start event) keep their element order.
  for (const e of graph.elements) if (!seen.has(e.id)) order.push(e.id);
  // An id the model must echo back is a plain identifier; a task with any other id gets no form.
  const userTasks = order
    .map((id) => els.get(id)!)
    .filter((e) => e.type === USER_TASK && SAFE_ID_RE.test(e.id));
  const tIdx = new Map(userTasks.map((t, i) => [t.id, i + 1]));
  const tag = (id: string) => `T${tIdx.get(id)}`;

  // User Tasks before a node, walking back through any other node, `maxDepth` tasks deep.
  const upstreamOf = (start: string, maxDepth: number): string[] => {
    const acc: string[] = [];
    const visited = new Set<string>([start]);
    let frontier = [start];
    for (let depth = 0; depth < maxDepth && frontier.length; depth++) {
      const nextFrontier: string[] = [];
      const stack = [...frontier];
      while (stack.length) {
        const id = stack.shift()!;
        for (const f of inn.get(id) ?? []) {
          if (visited.has(f.from)) continue;
          visited.add(f.from);
          if (tIdx.has(f.from)) {
            acc.push(f.from);
            nextFrontier.push(f.from);
          } else stack.push(f.from);
        }
      }
      frontier = nextFrontier;
    }
    return acc;
  };

  // Decision gateways reached from the task through gateway-only chains.
  const gatewaysAfter = (start: string): RichGraphElement[] => {
    const found: RichGraphElement[] = [];
    const visited = new Set<string>([start]);
    const walk = (id: string) => {
      for (const f of out.get(id) ?? []) {
        const e = els.get(f.to)!;
        if (!DECISION_GATEWAYS.has(e.type) || visited.has(e.id)) continue;
        visited.add(e.id);
        found.push(e);
        walk(e.id);
      }
    };
    walk(start);
    return found;
  };

  const laneById = new Map((graph.lanes ?? []).map((l) => [l.id, l]));
  const poolById = new Map((graph.pools ?? []).map((p) => [p.id, p]));

  const tasks: TaskContext[] = userTasks.map((t, i) => {
    const lane = t.laneId ? laneById.get(t.laneId) : undefined;
    const pool = lane?.poolId ? poolById.get(lane.poolId) : undefined;
    const gateways = gatewaysAfter(t.id).map<GatewayRef>((g) => ({
      id: g.id,
      name: g.name,
      branches: (out.get(g.id) ?? []).map((f) => ({
        label: f.label ?? (isPlaceholderCondition(f.condition) ? undefined : f.condition) ?? '?',
        target: f.to,
      })),
    }));
    const next = (out.get(t.id) ?? []).map((f) => f.to).filter((id) => tIdx.has(id));
    return {
      index: i + 1,
      id: t.id,
      name: t.name,
      description: t.description,
      lane: lane?.name,
      role: lane?.role,
      pool: pool?.name,
      assignee: t.attributes?.assignee,
      inputs: t.attributes?.inputs,
      outputs: t.attributes?.outputs,
      loop: t.loop?.type,
      boundary: (boundaries.get(t.id) ?? []).map(
        (b) => `${b.eventDefinition ?? 'event'} "${oneLine(b.name, 60)}"`
      ),
      upstream: upstreamOf(t.id, UPSTREAM_DEPTH),
      ancestors: upstreamOf(t.id, Infinity),
      next,
      gateways,
    };
  });
  const byId = new Map(tasks.map((t) => [t.id, t]));

  const nameOf = (id: string) => els.get(id)?.name ?? id;
  const hashes: Record<string, string> = {};
  const legacyHashes: Record<string, string> = {};
  for (const t of tasks) {
    const hashOf = (branches: (g: GatewayRef) => unknown) =>
      fnv1a(
        JSON.stringify([
          t.id,
          t.name,
          t.description ?? '',
          t.lane ?? '',
          t.role ?? '',
          t.pool ?? '',
          t.assignee ?? '',
          t.inputs ?? [],
          t.outputs ?? [],
          t.loop ?? '',
          t.boundary,
          t.upstream.map((id) => [id, nameOf(id)]),
          t.gateways.map((g) => [g.id, g.name, branches(g)]),
        ])
      );
    hashes[t.id] = hashOf((g) => g.branches.map((b) => [b.label, b.target]));
    legacyHashes[t.id] = hashOf((g) =>
      (out.get(g.id) ?? []).map((f) => [f.label ?? f.condition ?? '?', f.to])
    );
  }

  const ctx: FormContext = {
    lang,
    taskIds: tasks.map((t) => t.id),
    tasks,
    byId,
    upstream: Object.fromEntries(tasks.map((t) => [t.id, t.upstream])),
    ancestors: Object.fromEntries(tasks.map((t) => [t.id, t.ancestors])),
    gatewayTasks: new Set(tasks.filter((t) => t.gateways.length > 0).map((t) => t.id)),
    hashes,
    legacyHashes,
    outline: '',
  };

  const lines: string[] = [];
  const desc = oneLine(graph.description || graph.process.description, 400);
  lines.push(
    `[PROCESS] ${oneLine(graph.process.name, 120)}${desc ? ` - ${desc}` : ''} (lang: ${lang})`
  );
  if (graph.process.goal) lines.push(`[GOAL] ${oneLine(graph.process.goal, 300)}`);
  if (graph.meta.originalPrompt)
    lines.push(`[ORIGINAL REQUEST] ${oneLine(graph.meta.originalPrompt, 500)}`);
  const recent = graph.meta.editHistory.slice(-RECENT_REQUESTS);
  if (recent.length) {
    lines.push('[RECENT REQUESTS]');
    for (const e of recent) lines.push(`- ${oneLine(e.prompt, 200)}`);
  }
  lines.push('[TASKS in flow order]');
  const target = (id: string) => (tIdx.has(id) ? tag(id) : oneLine(nameOf(id), 60));
  for (const t of tasks) {
    lines.push(
      `${tag(t.id)} ${t.id} "${oneLine(t.name, 120)}"${t.lane ? ` lane=${oneLine(t.lane, 60)}` : ''}`
    );
    const about: string[] = [];
    if (t.pool && (graph.pools?.length ?? 0) > 1) about.push(`pool: ${oneLine(t.pool, 60)}`);
    if (t.role) about.push(`role: ${oneLine(t.role, 80)}`);
    if (t.assignee) about.push(`assignee: ${oneLine(t.assignee, 60)}`);
    if (t.loop) about.push(`repeats: ${t.loop} multi-instance`);
    if (t.boundary.length) about.push(`events: ${t.boundary.join('; ')}`);
    if (about.length) lines.push(`   ${about.join(' · ')}`);
    if (t.description) lines.push(`   about: ${oneLine(t.description, 240)}`);
    const data: string[] = [];
    if (t.inputs?.length) data.push(`in ${t.inputs.map((x) => oneLine(x, 40)).join(', ')}`);
    if (t.outputs?.length) data.push(`out ${t.outputs.map((x) => oneLine(x, 40)).join(', ')}`);
    if (data.length) lines.push(`   data hints: ${data.join('; ')}`);
    const parts: string[] = [];
    if (t.upstream.length) parts.push(`prev: ${t.upstream.map(tag).join(', ')}`);
    if (t.next.length) parts.push(`next: ${t.next.map(tag).join(', ')}`);
    if (t.gateways.length)
      parts.push(
        `then: ${t.gateways
          .map(
            (g) =>
              `gateway "${oneLine(g.name, 80) || '(unnamed)'}" [${g.branches
                .map((b) => `${oneLine(b.label, 60)}→${target(b.target)}`)
                .join(', ')}]`
          )
          .join('; ')}`
      );
    if (parts.length) lines.push(`   ${parts.join(' · ')}`);
  }
  ctx.outline = lines.join('\n');
  return ctx;
}

/** Hash of one task's context; changes when the task, a task before it or a gateway after it changes. */
export function contextHash(ctx: FormContext, taskId: string): string | undefined {
  return ctx.hashes[taskId];
}

/** Task ids whose stored `meta.contextHash` differs from the current one (or the one an earlier version wrote). A form without a hash is not stale. */
export function staleTaskIds(
  ctx: FormContext,
  forms: Readonly<Record<string, { meta: { contextHash?: string } }>>
): string[] {
  return ctx.taskIds.filter((id) => {
    const stored = forms[id]?.meta.contextHash;
    return stored !== undefined && stored !== ctx.hashes[id] && stored !== ctx.legacyHashes[id];
  });
}
