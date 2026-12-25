import { readLink } from '../../dmn/decisionLink';
import { extensionOf, placeholderItems, propOf } from '../../enginePlaceholders';
import { graphTarget } from '../../graphTarget';
import { isSequenceFlow } from '../../graphTopology';
import { ARTIFACT_TYPES, isSubprocessType } from '../../graphSchema';
import type { RichGraph, RichGraphElement, RichGraphFlow, RichGraphRoot } from '../../richGraphSchema';
import { assignIds, emptyRegistry, type IdRegistry } from '../ids';
import type { DocItem, DocLang, ItemStatus, ReqKind } from '../model';
import { fill, phrase } from '../templates/text';
import { GRAPH_TEXT, type GraphTextKey } from './graph.text';

/**
 * Graph sections of the requirements document, derived from the diagram alone (no forms, no
 * decision tables, no model): actors, the step list, user stories, functional requirements,
 * integrations, events and exceptions, engine notes. Every fact comes from a RichGraph field; what
 * the diagram does not say is written as a `confirm` item, never guessed. Engine data (`ext`) is
 * read only for its kind (a Java class, a job worker, a decision table) and for refs the diagram
 * already shows (decision id, called process); a value, a mapping or a class name is never copied.
 */

/** A step of the diagram in flow order, for the traceability matrix. */
export interface StepRef {
  id: string;
  name: string;
  /** BPMN type, e.g. `bpmn:UserTask`. */
  type: string;
  lane?: string;
  pool?: string;
}

export interface GraphSections {
  users: DocItem[];
  flow: DocItem[];
  stories: DocItem[];
  functional: DocItem[];
  integrations: DocItem[];
  /** Events and timing (`EVT`) first, then exceptions (`EXC`). */
  events: DocItem[];
  engine: DocItem[];
  steps: StepRef[];
  /** The registry after this call; the caller threads it into the next deriver. */
  registry: IdRegistry;
}

const MAX_NAMED_STEPS = 3;
const FLOW_KIND = (f: RichGraphFlow) => f.kind ?? 'sequence';
const DECISION_GATEWAYS = new Set(['bpmn:ExclusiveGateway', 'bpmn:InclusiveGateway', 'bpmn:ComplexGateway']);
const AUTO_TASKS = new Set(['bpmn:ServiceTask', 'bpmn:ScriptTask']);
const IMPLEMENTED = new Set(['bpmn:ServiceTask', 'bpmn:SendTask', 'bpmn:BusinessRuleTask', 'bpmn:ScriptTask', 'bpmn:CallActivity']);
export const TASK_LIKE = new Set([
  'bpmn:Task',
  'bpmn:UserTask',
  'bpmn:ServiceTask',
  'bpmn:ScriptTask',
  'bpmn:ManualTask',
  'bpmn:SendTask',
  'bpmn:ReceiveTask',
  'bpmn:BusinessRuleTask',
  'bpmn:CallActivity',
]);
const RAISING = new Set(['bpmn:EndEvent', 'bpmn:IntermediateThrowEvent']);
const ROOT_DEFS = ['message', 'signal', 'error', 'escalation'] as const;
type RootDef = (typeof ROOT_DEFS)[number];

/** Whitespace collapsed; diagram text is otherwise kept as written. */
const clean = (text: string | undefined): string => (text ?? '').replace(/\s+/g, ' ').trim();
const blank = (value: unknown): boolean => value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
const stripPeriod = (text: string) => text.replace(/[.\s]+$/, '');
const quote = (name: string) => `"${name}"`;

/**
 * A step name inside a sentence ("I can fill in leave form"): the first letter goes lower case
 * unless the word looks like an acronym or a proper name written in capitals (`HR`, `SMS`).
 */
export function lowerFirst(name: string): string {
  const text = stripPeriod(clean(name));
  const first = text.charAt(0);
  const second = text.charAt(1);
  if (first === '' || first === first.toLowerCase()) return text;
  if (second !== '' && second === second.toUpperCase() && second !== second.toLowerCase()) return text;
  return first.toLowerCase() + text.slice(1);
}

export function deriveGraphSections(
  graph: RichGraph,
  lang: DocLang,
  registry: IdRegistry = emptyRegistry(),
): GraphSections {
  const table = GRAPH_TEXT[lang];
  const t = (key: GraphTextKey, vars?: Record<string, string | number>) => fill(table[key], vars);
  const target = graphTarget(graph);

  const els = new Map(graph.elements.map((e) => [e.id, e]));
  const lanes = new Map((graph.lanes ?? []).map((l) => [l.id, l]));
  const pools = new Map((graph.pools ?? []).map((p) => [p.id, p]));
  const sequence = graph.flows.filter((f) => isSequenceFlow(f) && els.has(f.from) && els.has(f.to));
  const outgoing = new Map<string, RichGraphFlow[]>();
  for (const f of sequence) (outgoing.get(f.from) ?? outgoing.set(f.from, []).get(f.from)!).push(f);
  const boundaries = new Map<string, RichGraphElement[]>();
  for (const e of graph.elements)
    if (e.type === 'bpmn:BoundaryEvent' && e.attachedTo && els.has(e.attachedTo))
      (boundaries.get(e.attachedTo) ?? boundaries.set(e.attachedTo, []).get(e.attachedTo)!).push(e);

  // Flow order: breadth first from the start events, boundary events right after their task; what
  // nothing reaches keeps its element order.
  const order: string[] = [];
  const seen = new Set<string>();
  const queue = graph.elements.filter((e) => e.type === 'bpmn:StartEvent').map((e) => e.id);
  while (queue.length) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    order.push(id);
    for (const f of outgoing.get(id) ?? []) queue.push(f.to);
    for (const b of boundaries.get(id) ?? []) queue.push(b.id);
  }
  for (const e of graph.elements) if (!seen.has(e.id)) order.push(e.id);
  const ordered = order.map((id) => els.get(id)!).filter((e) => !ARTIFACT_TYPES[e.type]);

  const placeholders = new Map(placeholderItems(graph).map((p) => [p.id, p.kinds]));
  const hasPlaceholder = (id: string, kind: string) => placeholders.get(id)?.includes(kind) ?? false;

  const nameOf = (e: RichGraphElement) => clean(e.name) || clean(e.label);
  const shown = (e: RichGraphElement) => nameOf(e) || t('text.unnamed');
  const laneOf = (e: RichGraphElement) => (e.laneId ? lanes.get(e.laneId) : undefined);
  const laneName = (e: RichGraphElement) => {
    const lane = laneOf(e);
    return lane ? clean(lane.name) || t('text.unnamedLane') : undefined;
  };
  const poolName = (e: RichGraphElement) => {
    const pool = laneOf(e)?.poolId ? pools.get(laneOf(e)!.poolId!) : undefined;
    return pool ? clean(pool.name) : undefined;
  };

  const defKey = (e: RichGraphElement) => (`def.${e.eventDefinition ?? 'none'}` as GraphTextKey);
  const typeLabel = (e: RichGraphElement) => {
    const key = `type.${e.type}` as GraphTextKey;
    const label = key in table ? t(key) : e.type;
    return e.eventDefinition && e.type !== 'bpmn:BoundaryEvent' ? t('step.typeWithDef', { type: label, def: t(defKey(e)) }) : label;
  };

  const loopText = (e: RichGraphElement) => (e.loop ? t(`loop.${e.loop.type}` as GraphTextKey) : undefined);
  const withLoop = (text: string, e: RichGraphElement) => {
    const loop = loopText(e);
    return loop ? `${stripPeriod(text)} (${loop}).` : text;
  };

  /** Root a message, signal, error or escalation event points to, as sentence part; placeholders are not facts. */
  const rootOf = (e: RichGraphElement, def: RootDef): { root?: RichGraphRoot; named: boolean } => {
    const list = { message: graph.messages, signal: graph.signals, error: graph.errors, escalation: graph.escalations }[def];
    const root = e.ref ? list?.find((r) => r.id === e.ref) : undefined;
    return { root, named: root !== undefined && clean(root.name) !== '' && !hasPlaceholder(e.id, def) };
  };
  const rootText = (e: RichGraphElement, def: RootDef) => {
    const { root, named } = rootOf(e, def);
    return named
      ? t('int.root', { def: t(`def.${def}` as GraphTextKey), name: clean(root!.name) })
      : t('int.rootUnnamed', { def: t(`def.${def}` as GraphTextKey) });
  };
  const isRootDef = (def: string | undefined): def is RootDef => (ROOT_DEFS as readonly string[]).includes(def ?? '');

  // ---- items before ids --------------------------------------------------------------------
  interface Pending {
    key: string;
    text: string;
    refs: string[];
    status: ItemStatus;
  }
  const pending = (key: string, text: string, refs: string[], status: ItemStatus = 'ok'): Pending => ({ key, text, refs, status });
  let reg = registry;
  const finish = (rows: Pending[], kind?: ReqKind): DocItem[] => {
    let ids = new Map<string, string>();
    if (kind) {
      const result = assignIds(reg, kind, rows.map((r) => r.key));
      reg = result.registry;
      ids = result.ids;
    }
    return rows.map((r) => ({
      ...(kind ? { reqId: ids.get(r.key) } : {}),
      text: r.text,
      refs: r.refs,
      status: r.status,
      origin: 'derived' as const,
    }));
  };

  // ---- actors ------------------------------------------------------------------------------
  const actorRows: Pending[] = [];
  const sortedLanes = [...(graph.lanes ?? [])].sort((a, b) => a.order - b.order);
  const laneRow = (lane: (typeof sortedLanes)[number]): Pending => {
    let head = t('actor.base', { name: clean(lane.name) || t('text.unnamedLane') });
    const pool = lane.poolId ? pools.get(lane.poolId) : undefined;
    const parent = lane.parentLaneId ? lanes.get(lane.parentLaneId) : undefined;
    if (pool && pools.size > 1) head += t('actor.in', { pool: clean(pool.name) });
    if (parent) head += t('actor.partOf', { parent: clean(parent.name) || t('text.unnamedLane') });
    const details: string[] = [];
    if (!blank(lane.role)) details.push(t('actor.role', { role: clean(lane.role) }));
    const duties = (lane.responsibilities ?? []).map(clean).filter(Boolean);
    if (duties.length) details.push(t('actor.responsibilities', { list: duties.join('; ') }));
    if (!blank(lane.description)) details.push(clean(lane.description));
    return pending(lane.id, details.length ? `${head} — ${details.join(' ')}` : head, [lane.id]);
  };
  const usedLanes = new Set<string>();
  for (const pool of graph.pools ?? []) {
    const own = sortedLanes.filter((l) => l.poolId === pool.id);
    if (pool.blackBox) {
      actorRows.push(pending(pool.id, t('actor.external', { name: clean(pool.name) || t('text.unnamed') }), [pool.id], 'confirm'));
      continue;
    }
    if (own.length === 0) {
      const details = [
        !blank(pool.role) ? t('actor.role', { role: clean(pool.role) }) : '',
        !blank(pool.description) ? clean(pool.description) : '',
      ].filter(Boolean);
      const head = t('actor.participant', { name: clean(pool.name) || t('text.unnamed') });
      actorRows.push(pending(pool.id, details.length ? `${head} — ${details.join(' ')}` : head, [pool.id]));
    }
    for (const lane of own) {
      usedLanes.add(lane.id);
      actorRows.push(laneRow(lane));
    }
  }
  for (const lane of sortedLanes) if (!usedLanes.has(lane.id)) actorRows.push(laneRow(lane));
  // People named as assignee that no lane stands for.
  const laneNames = new Set(sortedLanes.map((l) => clean(l.name).toLowerCase()));
  const assignees = new Map<string, { name: string; steps: RichGraphElement[] }>();
  for (const e of ordered) {
    const name = clean(e.attributes?.assignee);
    if (!name || laneNames.has(name.toLowerCase())) continue;
    const entry = assignees.get(name.toLowerCase()) ?? { name, steps: [] };
    entry.steps.push(e);
    assignees.set(name.toLowerCase(), entry);
  }
  for (const [key, { name, steps }] of assignees) {
    const named = steps.slice(0, MAX_NAMED_STEPS).map((s) => quote(shown(s))).join(', ');
    const more = steps.length > MAX_NAMED_STEPS ? ` ${phrase(lang, 'phrase.more', { count: steps.length - MAX_NAMED_STEPS })}` : '';
    actorRows.push(pending(`assignee:${key}`, t('actor.assignee', { name, steps: named + more }), steps.map((s) => s.id)));
  }
  if (actorRows.length === 0) actorRows.push(pending('none', t('actor.none'), [], 'confirm'));

  // ---- step list ---------------------------------------------------------------------------
  const flowRows = ordered.map((e) => {
    const lane = laneName(e);
    const vars = { name: shown(e), type: typeLabel(e), lane: lane ?? '' };
    const line = t(lane ? 'step.line' : 'step.lineNoLane', vars);
    const description = clean(e.description);
    return pending(e.id, withLoop(description ? `${line} — ${description}` : line, e), [e.id]);
  });
  const steps: StepRef[] = ordered.map((e) => ({
    id: e.id,
    name: nameOf(e),
    type: e.type,
    ...(laneName(e) ? { lane: laneName(e) } : {}),
    ...(poolName(e) ? { pool: poolName(e) } : {}),
  }));

  // ---- user stories ------------------------------------------------------------------------
  const storyRows = ordered
    .filter((e) => e.type === 'bpmn:UserTask')
    .map((e) => {
      const task = nameOf(e) ? lowerFirst(nameOf(e)) : t('text.unnamed');
      const lane = laneName(e);
      const text = lane ? phrase(lang, 'phrase.story', { lane, task }) : t('story.noLane', { task });
      return pending(e.id, text, [e.id], lane && nameOf(e) ? 'ok' : 'confirm');
    });

  // ---- functional requirements -------------------------------------------------------------
  const functionalRows: Pending[] = [];
  for (const e of ordered) {
    const task = nameOf(e) ? lowerFirst(nameOf(e)) : t('text.unnamed');
    const quoted = shown(e);
    let text: string | undefined;
    let status: ItemStatus = nameOf(e) ? 'ok' : 'confirm';
    if (e.type === 'bpmn:UserTask') {
      const lane = laneName(e);
      text = lane ? phrase(lang, 'phrase.fr.user', { lane, task }) : t('fr.userNoLane', { task });
      if (!lane) status = 'confirm';
    } else if (AUTO_TASKS.has(e.type)) text = phrase(lang, 'phrase.fr.auto', { task });
    else if (e.type === 'bpmn:BusinessRuleTask') text = t('fr.rule', { task: quoted });
    else if (e.type === 'bpmn:SendTask') text = t('fr.send', { task: quoted });
    else if (e.type === 'bpmn:ReceiveTask') text = t('fr.receive', { task: quoted });
    else if (e.type === 'bpmn:CallActivity') text = t('fr.call', { task: quoted });
    else if (isSubprocessType(e.type)) text = t('fr.subprocess', { task: quoted });
    else if (e.type === 'bpmn:Task') {
      text = t('fr.generic', { task: quoted });
      status = 'confirm';
    } else if (DECISION_GATEWAYS.has(e.type) && (outgoing.get(e.id)?.length ?? 0) >= 2) {
      text = phrase(lang, 'phrase.fr.route', { gateway: quoted });
      if (!nameOf(e)) status = 'confirm';
      functionalRows.push(pending(e.id, text, [e.id], status));
      continue;
    }
    if (text) functionalRows.push(pending(e.id, withLoop(text, e), [e.id], status));
  }

  // ---- integrations ------------------------------------------------------------------------
  const integrationRows: Pending[] = [];
  for (const e of ordered) {
    const name = shown(e);
    const system = clean(e.attributes?.system);
    if (e.type === 'bpmn:ServiceTask') {
      integrationRows.push(
        system
          ? pending(e.id, t('int.service', { name, system }), [e.id])
          : pending(e.id, t('int.serviceNoSystem', { name }), [e.id], 'confirm'),
      );
    } else if (e.type === 'bpmn:SendTask' || e.type === 'bpmn:ReceiveTask') {
      const key = e.type === 'bpmn:SendTask' ? 'send' : 'receive';
      integrationRows.push(
        system
          ? pending(e.id, t(`int.${key}` as GraphTextKey, { name, system }), [e.id])
          : pending(e.id, t(`int.${key}NoSystem` as GraphTextKey, { name }), [e.id], 'confirm'),
      );
    } else if (e.type === 'bpmn:CallActivity') {
      const called = clean(e.calledElement);
      integrationRows.push(
        called
          ? pending(e.id, t('int.call', { name, called }), [e.id])
          : pending(e.id, t('int.callNoTarget', { name }), [e.id], 'confirm'),
      );
    } else if (e.type !== 'bpmn:BoundaryEvent' && (e.eventDefinition === 'message' || e.eventDefinition === 'signal')) {
      const def = e.eventDefinition;
      const { named } = rootOf(e, def);
      const key = e.type === 'bpmn:StartEvent' || e.type === 'bpmn:IntermediateCatchEvent' ? 'int.messageEventCatch' : 'int.messageEventThrow';
      integrationRows.push(
        pending(e.id, t(key, { def: t(defKey(e)), name, message: rootText(e, def) }), [e.id], named ? 'ok' : 'confirm'),
      );
    }
  }
  const endpoint = (id: string): string => {
    const e = els.get(id);
    if (e) {
      const pool = poolName(e);
      return pool ? t('int.endpoint', { name: shown(e), pool }) : t('int.endpointPlain', { name: shown(e) });
    }
    const pool = pools.get(id);
    return pool ? clean(pool.name) || t('text.unnamed') : t('text.unnamed');
  };
  for (const f of graph.flows) {
    if (FLOW_KIND(f) !== 'message') continue;
    const rootName = clean(graph.messages?.find((m) => m.id === f.ref)?.name) || clean(f.label);
    const message = rootName ? t('int.messageFlowNamed', { name: rootName }) : t('int.messageFlowUnnamed');
    integrationRows.push(
      pending(f.id, t('int.messageFlow', { from: endpoint(f.from), message, to: endpoint(f.to) }), [f.from, f.to], rootName ? 'ok' : 'confirm'),
    );
  }

  // ---- events, timing and exceptions --------------------------------------------------------
  const timerText = (e: RichGraphElement): { value?: string; known: boolean } => {
    const timer = e.timer;
    if (!timer || blank(timer.value) || hasPlaceholder(e.id, 'timer')) return { known: false };
    return { value: clean(timer.value), known: true };
  };
  const timerRows: Pending[] = [];
  let anyTimer = false;
  for (const e of ordered) {
    const isTimer = e.eventDefinition === 'timer' || e.timer !== undefined;
    if (isTimer) anyTimer = true;
    if (e.type === 'bpmn:BoundaryEvent') continue;
    const name = shown(e);
    if (isTimer) {
      const { value, known } = timerText(e);
      const key = known ? (`evt.timer${{ duration: 'Duration', date: 'Date', cycle: 'Cycle' }[e.timer!.type]}` as GraphTextKey) : 'evt.timerUnknown';
      timerRows.push(pending(`timer:${e.id}`, t(key, { name, value: value ?? '' }), [e.id], known ? 'ok' : 'confirm'));
    } else if (e.eventDefinition === 'conditional') {
      timerRows.push(pending(`timer:${e.id}`, t('evt.conditional', { name }), [e.id]));
    }
  }
  const durationRows: Pending[] = [];
  for (const e of ordered) {
    const duration = clean(e.attributes?.duration);
    if (!duration) continue;
    anyTimer = true;
    durationRows.push(pending(`duration:${e.id}`, t('evt.duration', { name: shown(e), duration }), [e.id]));
  }
  const eventRows = [...timerRows, ...durationRows];
  if (!anyTimer && ordered.length > 0) eventRows.push(pending('sla', t('evt.noTimers'), [], 'confirm'));

  const exceptionRows: Pending[] = [];
  for (const e of ordered) {
    const name = shown(e);
    const def = e.eventDefinition;
    if (e.type === 'bpmn:BoundaryEvent') {
      const host = e.attachedTo ? els.get(e.attachedTo) : undefined;
      if (!host) continue;
      let status: ItemStatus = 'ok';
      const parts = [
        t('exc.boundary', {
          def: t(defKey(e)),
          name,
          task: shown(host),
          mode: t(e.cancelActivity === false ? 'exc.parallel' : 'exc.interrupts'),
        }),
      ];
      if (def === 'timer' || e.timer) {
        const { value, known } = timerText(e);
        parts.push(known ? t('exc.timerTime', { value: value! }) : t('exc.timerUnknown'));
        if (!known) status = 'confirm';
      } else if (isRootDef(def) && (def === 'error' || def === 'escalation')) {
        const { root, named } = rootOf(e, def);
        const code = clean(root?.code);
        if (hasPlaceholder(e.id, def)) status = 'confirm';
        else if (named && code) parts.push(t('exc.rootCode', { code }));
      }
      const next = [...new Set((outgoing.get(e.id) ?? []).map((f) => quote(shown(els.get(f.to)!))))];
      if (next.length) parts.push(t('exc.nextStep', { target: next.join(', ') }));
      else {
        parts.push(t('exc.noNextStep'));
        status = 'confirm';
      }
      exceptionRows.push(pending(e.id, parts.join(' '), [e.id, host.id], status));
    } else if (def === 'error' || def === 'escalation') {
      const { named } = rootOf(e, def);
      const key = RAISING.has(e.type) ? 'exc.raise' : 'exc.catch';
      exceptionRows.push(pending(e.id, t(key, { name, root: rootText(e, def) }), [e.id], named ? 'ok' : 'confirm'));
    }
  }
  if (exceptionRows.length === 0 && ordered.some((e) => TASK_LIKE.has(e.type)))
    exceptionRows.push(pending('none', t('exc.none'), [], 'confirm'));

  // ---- engine notes (kinds and refs only) ----------------------------------------------------
  const engineRows: Pending[] = [pending('target', t(`eng.target.${target}` as GraphTextKey), [])];
  if (target !== 'none') {
    const hasProp = (e: RichGraphElement, name: string) =>
      !blank(propOf(e.ext, name)) || Object.values(e.ext?.nested ?? {}).some((body) => !blank(body.props?.[name]));
    const implementationOf = (e: RichGraphElement): { kind: string; ref?: string } | undefined => {
      if (e.type === 'bpmn:BusinessRuleTask') {
        const link = readLink(e, target);
        if (link) return { kind: 'decision', ref: link.decisionId };
      }
      if (e.type === 'bpmn:CallActivity') {
        const called = clean(e.calledElement);
        if (called) return { kind: 'calledProcess', ref: called };
        return extensionOf(e.ext, 'zeebe:CalledElement') ? { kind: 'calledProcess' } : undefined;
      }
      if (e.type === 'bpmn:ScriptTask') {
        if (target === 'c7' ? !blank(e.script) : extensionOf(e.ext, 'zeebe:Script') !== undefined) return { kind: 'script' };
        return undefined;
      }
      if (target === 'c7') {
        if (hasProp(e, 'camunda:class')) return { kind: 'class' };
        if (hasProp(e, 'camunda:delegateExpression')) return { kind: 'delegateExpression' };
        if (hasProp(e, 'camunda:expression')) return { kind: 'expression' };
        if (hasProp(e, 'camunda:topic') || propOf(e.ext, 'camunda:type') === 'external') return { kind: 'external' };
        if (extensionOf(e.ext, 'camunda:Connector')) return { kind: 'connector' };
        return undefined;
      }
      return blank(extensionOf(e.ext, 'zeebe:TaskDefinition')?.type) ? undefined : { kind: 'job' };
    };
    for (const e of ordered) {
      const name = shown(e);
      const found = placeholders.get(e.id) ?? [];
      const implementationIsPlaceholder = found.includes('implementation') || found.includes('script');
      if (IMPLEMENTED.has(e.type) && !implementationIsPlaceholder) {
        const impl = implementationOf(e);
        const kindKey = impl ? (`eng.kind.${impl.kind}` as GraphTextKey) : undefined;
        if (impl && kindKey) {
          engineRows.push(
            pending(
              `step:${e.id}`,
              impl.ref
                ? t('eng.stepRef', { name, kind: t(kindKey), ref: impl.ref })
                : t('eng.step', { name, kind: t(kindKey) }),
              [e.id],
            ),
          );
        } else engineRows.push(pending(`step:${e.id}`, t('eng.notSet', { name }), [e.id], 'confirm'));
      }
      if (found.length) {
        const what = found
          .map((kind) => (`eng.ph.${kind}` in table ? t(`eng.ph.${kind}` as GraphTextKey) : kind))
          .join(', ');
        engineRows.push(pending(`placeholder:${e.id}`, t('eng.placeholder', { name, what }), [e.id], 'confirm'));
      }
    }
  }

  // ---- ids, in a fixed kind order so a run is repeatable ------------------------------------
  const stories = finish(storyRows, 'US');
  const functional = finish(functionalRows, 'FR');
  const integrations = finish(integrationRows, 'INT');
  const events = [...finish(eventRows, 'EVT'), ...finish(exceptionRows, 'EXC')];
  return {
    users: finish(actorRows),
    flow: finish(flowRows),
    stories,
    functional,
    integrations,
    events,
    engine: finish(engineRows),
    steps,
    registry: reg,
  };
}
