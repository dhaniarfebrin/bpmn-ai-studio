import { oneLine } from '@/lib/forms/formContext';
import { ARTIFACT_TYPES } from '@/lib/graphSchema';
import type { RichGraph, RichGraphElement, RichGraphFlow } from '@/lib/richGraphSchema';
import { assignIds, type IdRegistry } from '../ids';
import type { DocItem, DocLang } from '../model';
import { pathsPhrase, type PathsTextKey } from './paths.text';

/** At most this many paths are listed; a path that needs more steps is left out. Loops run once. */
export const MAX_PATHS = 30;
export const MAX_STEPS = 200;
/** Guards against a diagram whose path count explodes: runs of the walker, and paths counted past the cap. */
const MAX_WORK = 5000;
const MAX_COUNTED = 1000;
const NAME_MAX = 80;

export interface PathCriterion {
  /** Id of the acceptance criterion item (`AC-01`). */
  reqId: string;
  /** Start of the path, decisions taken on it, and what follows: wording without the Given/When/Then word. */
  given: string;
  when: string[];
  then: string[];
}

export interface PathsResult {
  /** One `AC` item per listed path (text = Given/When/Then lines joined by `\n`), then notes. */
  items: DocItem[];
  registry: IdRegistry;
  criteria: PathCriterion[];
  /** A cap hit (path count, path length or work budget): the list does not cover every path. */
  partial: boolean;
}

interface Choice {
  gatewayId: string;
  flow: RichGraphFlow;
}

interface Walk {
  start: string;
  queue: string[];
  trail: string[];
  visits: Map<string, number>;
  arrivals: Map<string, number>;
  waiting: string[];
  choices: Choice[];
  ends: string[];
  deadEnds: string[];
  parallel: boolean;
}

const isSequence = (f: RichGraphFlow) => (f.kind ?? 'sequence') === 'sequence';
const GATEWAYS = new Set([
  'bpmn:ExclusiveGateway',
  'bpmn:InclusiveGateway',
  'bpmn:ComplexGateway',
  'bpmn:ParallelGateway',
  'bpmn:EventBasedGateway',
]);
/** Elements that are not a step of the path on their own. */
const NOT_A_STEP = new Set(['bpmn:StartEvent', 'bpmn:EndEvent', 'bpmn:BoundaryEvent', ...GATEWAYS]);

/**
 * Acceptance criteria from the sequence flows: every start-to-end path, bounded. An exclusive,
 * inclusive, complex or event-based gateway (and a task with conditional flows) splits into one
 * path per branch; a parallel split runs all branches in the same path. A node is visited at most
 * twice, so a loop runs once. Boundary events, event subprocesses and the insides of a subprocess
 * are left to the other sections; a subprocess counts as one step.
 *
 * Ids: a path is identified by its start and the branches taken, not by the steps in between, so
 * adding a task to a path keeps its `AC` number.
 */
export function derivePaths(graph: RichGraph, lang: DocLang, registry: IdRegistry): PathsResult {
  const t = (key: PathsTextKey, vars?: Record<string, string | number>) =>
    pathsPhrase(lang, key, vars);
  const q = (s: string) => `"${s}"`;

  const els = new Map<string, RichGraphElement>(graph.elements.map((e) => [e.id, e]));
  const inScope = (e: RichGraphElement) => !e.subprocessId && !ARTIFACT_TYPES[e.type];
  const out = new Map<string, RichGraphFlow[]>();
  const into = new Map<string, RichGraphFlow[]>();
  for (const f of graph.flows) {
    const from = els.get(f.from);
    const to = els.get(f.to);
    if (!isSequence(f) || !from || !to || !inScope(from) || !inScope(to)) continue;
    (out.get(f.from) ?? out.set(f.from, []).get(f.from)!).push(f);
    (into.get(f.to) ?? into.set(f.to, []).get(f.to)!).push(f);
  }

  const nameOf = (id: string) => {
    const el = els.get(id);
    return oneLine(el?.name || el?.label, NAME_MAX);
  };
  const stepName = (id: string) => nameOf(id) || t('step.unnamed');

  const topLevel = graph.elements.filter(inScope);
  let starts = topLevel.filter(
    (e) => e.type === 'bpmn:StartEvent' && !e.triggeredByEvent && !e.attachedTo,
  );
  if (starts.length === 0)
    starts = topLevel.filter(
      (e) =>
        !into.has(e.id) &&
        !e.attachedTo &&
        !e.triggeredByEvent &&
        !NOT_A_STEP.has(e.type) &&
        (out.get(e.id)?.length ?? 0) > 0,
    );

  const fresh = (start: string): Walk => ({
    start,
    queue: [start],
    trail: [],
    visits: new Map(),
    arrivals: new Map(),
    waiting: [],
    choices: [],
    ends: [],
    deadEnds: [],
    parallel: false,
  });
  const fork = (w: Walk): Walk => ({
    ...w,
    queue: [...w.queue],
    trail: [...w.trail],
    visits: new Map(w.visits),
    arrivals: new Map(w.arrivals),
    waiting: [...w.waiting],
    choices: [...w.choices],
    ends: [...w.ends],
    deadEnds: [...w.deadEnds],
  });

  type Outcome =
    | { kind: 'done' }
    | { kind: 'pruned' }
    | { kind: 'long' }
    | { kind: 'branch'; walks: Walk[] };

  /** Runs one walk until it finishes, hits a loop's second repeat, grows too long, or splits. */
  const advance = (w: Walk): Outcome => {
    for (;;) {
      let id = w.queue.shift();
      if (id === undefined) {
        // Tokens left waiting at a join whose other branches were never taken (an exclusive split
        // before a parallel join): let the first one through instead of stalling.
        id = w.waiting.shift();
        if (id === undefined) return { kind: 'done' };
        w.arrivals.delete(id);
      } else {
        const el = els.get(id)!;
        const joinSize = into.get(id)?.length ?? 0;
        if (el.type === 'bpmn:ParallelGateway' && joinSize > 1) {
          const n = (w.arrivals.get(id) ?? 0) + 1;
          if (n < joinSize) {
            w.arrivals.set(id, n);
            if (!w.waiting.includes(id)) w.waiting.push(id);
            continue;
          }
          w.arrivals.delete(id);
          w.waiting = w.waiting.filter((x) => x !== id);
        }
      }
      const el = els.get(id)!;
      const seen = (w.visits.get(id) ?? 0) + 1;
      if (seen > 2) return { kind: 'pruned' };
      w.visits.set(id, seen);
      w.trail.push(id);
      if (w.trail.length > MAX_STEPS) return { kind: 'long' };

      if (el.type === 'bpmn:EndEvent') {
        w.ends.push(id);
        if (el.eventDefinition === 'terminate') {
          w.queue = [];
          w.waiting = [];
        }
        continue;
      }
      const flows = out.get(id) ?? [];
      if (flows.length === 0) {
        w.deadEnds.push(id);
        continue;
      }
      if (flows.length === 1) {
        w.queue.push(flows[0].to);
        continue;
      }
      const decides =
        el.type === 'bpmn:ParallelGateway'
          ? false
          : GATEWAYS.has(el.type) || flows.some((f) => f.condition || f.label);
      if (!decides) {
        w.parallel = true;
        for (const f of flows) w.queue.push(f.to);
        continue;
      }
      return {
        kind: 'branch',
        walks: flows.map((f) => {
          const next = fork(w);
          next.choices.push({ gatewayId: id!, flow: f });
          next.queue.push(f.to);
          return next;
        }),
      };
    }
  };

  const listed: Walk[] = [];
  let omitted = 0;
  let tooLong = 0;
  let unknownMore = false;
  const stack = starts.map((s) => fresh(s.id)).reverse();
  let work = 0;
  while (stack.length > 0) {
    if (++work > MAX_WORK) {
      unknownMore = true;
      break;
    }
    const w = stack.pop()!;
    const r = advance(w);
    if (r.kind === 'branch') {
      for (let i = r.walks.length - 1; i >= 0; i--) stack.push(r.walks[i]);
    } else if (r.kind === 'long') {
      tooLong++;
    } else if (r.kind === 'done') {
      if (listed.length < MAX_PATHS) listed.push(w);
      else if (++omitted >= MAX_COUNTED) {
        unknownMore = true;
        break;
      }
    }
  }

  const branchText = (c: Choice): string => {
    const gateway = nameOf(c.gatewayId);
    const gw = els.get(c.gatewayId)!;
    const target = stepName(c.flow.to);
    if (gw.type === 'bpmn:EventBasedGateway') return t('when.event', { event: q(target) });
    const branch = oneLine(c.flow.label || c.flow.condition, NAME_MAX);
    if (branch)
      return gateway
        ? t('when.answer', { gateway: q(gateway), branch: q(branch) })
        : t('when.branch', { branch: q(branch) });
    return gateway
      ? t('when.towards', { gateway: q(gateway), target: q(target) })
      : t('when.towardsAnon', { target: q(target) });
  };

  const pathKey = (w: Walk) =>
    [w.start, ...w.choices.map((c) => c.flow.id)].join('|');
  const keys: string[] = [];
  const seenKeys = new Set<string>();
  for (const w of listed) {
    let key = pathKey(w);
    for (let n = 2; seenKeys.has(key); n++) key = `${pathKey(w)}#${n}`;
    seenKeys.add(key);
    keys.push(key);
  }
  const { registry: next, ids } = assignIds(registry, 'AC', keys);

  const items: DocItem[] = [];
  const criteria: PathCriterion[] = [];
  listed.forEach((w, i) => {
    const startName = nameOf(w.start);
    const given = startName ? t('given.start', { start: q(startName) }) : t('given.startUnnamed');
    const when = w.choices.length > 0 ? w.choices.map(branchText) : [t('when.none')];
    const steps = w.trail
      .filter((id) => {
        const el = els.get(id)!;
        if (NOT_A_STEP.has(el.type)) return false;
        return !(el.type.endsWith('Event') && !nameOf(id));
      })
      .map((id) => q(stepName(id)));
    const endNames = [...new Set(w.ends.map((id) => nameOf(id)).filter(Boolean))];
    const endLine =
      w.ends.length === 0
        ? t('then.endDead', { last: q(stepName(w.deadEnds[w.deadEnds.length - 1] ?? w.start)) })
        : endNames.length > 0
          ? t('then.end', { end: endNames.map(q).join(' / ') })
          : t('then.endUnnamed');
    const then: string[] = [];
    if (steps.length > 0) then.push(t('then.steps', { steps: steps.join(' → ') }));
    if (w.parallel && steps.length > 0) then.push(t('then.parallel'));
    then.push(endLine);

    const lines = [
      t('line.given', { text: given }),
      ...when.map((text, k) => t(k === 0 ? 'line.when' : 'line.and', { text })),
      ...then.map((text, k) => t(k === 0 ? 'line.then' : 'line.and', { text })),
    ];
    const reqId = ids.get(keys[i])!;
    criteria.push({ reqId, given, when, then });
    items.push({
      reqId,
      text: lines.join('\n'),
      refs: [...new Set(w.trail)],
      status: w.ends.length === 0 ? 'confirm' : 'ok',
      origin: 'derived',
    });
  });

  const note = (text: string): DocItem => ({
    text,
    refs: [],
    status: 'ok',
    origin: 'derived',
  });
  if (omitted > 0 && !unknownMore) items.push(note(t('note.more', { count: omitted })));
  if (unknownMore) items.push(note(t('note.moreUnknown', { max: MAX_PATHS })));
  if (tooLong > 0) items.push(note(t('note.tooLong', { count: tooLong, max: MAX_STEPS })));
  if (items.length === 0)
    items.push({ text: t('note.none'), refs: [], status: 'confirm', origin: 'derived' });

  return {
    items,
    registry: next,
    criteria,
    partial: omitted > 0 || unknownMore || tooLong > 0,
  };
}
