import { ARTIFACT_TYPES, isSubprocessType } from '../../graphSchema';
import {
  DECISION_GATEWAYS,
  depthOf,
  hostOf,
  indexGraph,
  pickBranch,
  topLevelStarts,
  type GraphIndex,
} from '../../graphTopology';
import type { RichGraph, RichGraphElement } from '../../richGraphSchema';
import type { DocItem, DocLang, DocStep, DocTable } from '../model';
import { placeTables, uniqueText, type TableWords } from '../tables';
import { fill } from '../templates/text';
import { GRAPH_TEXT, type GraphTextKey } from './graph.text';
import type { ScreenTable } from './forms';
import { JOURNEY_TEXT } from './journey.text';
import type { RuleTable } from './rules';

/**
 * The SRS journey: the process in reading order, one card per step. `journeyOrder` is the pure walk
 * (depth first from the start events, a node once); `groupSteps` hangs the items the derivers already
 * made on those steps by their first ref. Nothing is derived again, so a requirement id is the same
 * in a card and in the other sections.
 */

type El = RichGraphElement;

export interface JourneyLink {
  to: string;
  /** Label of the sequence flow. */
  label: string;
  /** `next` goes to a step not printed yet or printed after this one, `join` to one on another branch, `back` to one on the path here (a loop). */
  kind: 'next' | 'join' | 'back';
  /** Set when the way out is a boundary event of this step (an exception), not a flow of the step itself. */
  boundary?: string;
}

export interface JourneyEntry {
  /** Element id; never a boundary event (its host carries it). */
  id: string;
  /** 1-based position in reading order. */
  number: number;
  /** Subprocess nesting. */
  depth: number;
  /** How the walk got here when it was not simply the previous step. */
  enter?:
    | { kind: 'branch'; from: string; label: string; parallel: boolean }
    | { kind: 'exception'; from: string; boundary: string }
    | { kind: 'unreached' };
  /** False for what no start event reaches. */
  reached: boolean;
  links: JourneyLink[];
}

export interface Journey {
  entries: JourneyEntry[];
  byId: Map<string, JourneyEntry>;
}

type Frame =
  | { kind: 'node'; id: string; parent?: string; enter?: JourneyEntry['enter'] }
  | { kind: 'sweep'; container: string };

const isStep = (e: El) => !ARTIFACT_TYPES[e.type] && e.type !== 'bpmn:BoundaryEvent';

/** The decision's own pick first (the yes branch), then the others in flow order. */
function outsOf(ix: GraphIndex, el: El) {
  const outs = ix.outOf(el.id).filter((f) => {
    const target = ix.els.get(f.to);
    return target !== undefined && isStep(target);
  });
  if (outs.length < 2 || !DECISION_GATEWAYS.has(el.type)) return outs;
  const first = pickBranch(ix, el.id);
  return [...outs.filter((f) => f.id === first), ...outs.filter((f) => f.id !== first)];
}

/** Where the token starts inside a subprocess: its start event, else the first child nothing flows into. */
function innerStart(ix: GraphIndex, kids: El[]): El | undefined {
  const flow = kids.filter((k) => !k.isForCompensation && !k.triggeredByEvent);
  return (
    flow.find((k) => k.type === 'bpmn:StartEvent') ?? flow.find((k) => ix.intoOf(k.id).length === 0)
  );
}

/** Reading order of the process; pure, and every flow element appears exactly once. */
export function journeyOrder(graph: RichGraph): Journey {
  const ix = indexGraph(graph);
  const all = graph.elements.filter(isStep);
  const kidsOf = new Map<string, El[]>();
  for (const e of all)
    if (e.subprocessId)
      (kidsOf.get(e.subprocessId) ?? kidsOf.set(e.subprocessId, []).get(e.subprocessId)!).push(e);

  const entries: JourneyEntry[] = [];
  const byId = new Map<string, JourneyEntry>();
  const parentOf = new Map<string, string | undefined>();
  const stack: Frame[] = [];
  let reached = true;

  const run = () => {
    while (stack.length > 0) {
      const frame = stack.pop()!;
      if (frame.kind === 'sweep') {
        const rest = (kidsOf.get(frame.container) ?? []).filter((k) => !byId.has(k.id));
        for (const k of rest.reverse())
          stack.push({ kind: 'node', id: k.id, parent: frame.container });
        continue;
      }
      const el = ix.els.get(frame.id);
      if (!el || !isStep(el) || byId.has(el.id)) continue;
      const entry: JourneyEntry = {
        id: el.id,
        number: entries.length + 1,
        depth: depthOf(ix, el),
        ...(frame.enter ? { enter: frame.enter } : {}),
        reached,
        links: [],
      };
      entries.push(entry);
      byId.set(el.id, entry);
      parentOf.set(el.id, frame.parent);

      const outs = outsOf(ix, el);
      const split = outs.length > 1;
      const parallel = el.type === 'bpmn:ParallelGateway';
      const next: Frame[] = outs.map((f) => ({
        kind: 'node',
        id: f.to,
        parent: el.id,
        ...(split
          ? { enter: { kind: 'branch', from: el.id, label: f.label ?? '', parallel } }
          : {}),
      }));
      const exceptions: Frame[] = ix.boundariesOf(el.id).flatMap((b) =>
        ix.outOf(b.id).map<Frame>((f) => ({
          kind: 'node',
          id: f.to,
          parent: el.id,
          enter: { kind: 'exception', from: el.id, boundary: b.id },
        }))
      );
      // Pushed last-first, so the children of a subprocess come first, then everything that follows it, and its
      // exceptions only once that main flow is read. A target shared with the main flow is then printed there.
      stack.push(...exceptions.reverse(), ...next.reverse());
      const kids = kidsOf.get(el.id);
      if (kids && isSubprocessType(el.type)) {
        stack.push({ kind: 'sweep', container: el.id });
        const start = innerStart(ix, kids);
        if (start) stack.push({ kind: 'node', id: start.id, parent: el.id });
      }
    }
  };
  const runFrom = (list: El[]) => {
    stack.push(...list.reverse().map<Frame>((e) => ({ kind: 'node', id: e.id })));
    run();
  };

  // Pools in diagram order (what sits in no pool first); each one: its start events, then its event subprocesses.
  const poolOf = (e: El) => ix.poolOf(e) ?? '';
  const poolKeys = ['', ...(graph.pools ?? []).map((p) => p.id)];
  const starts = topLevelStarts(ix);
  for (const key of poolKeys) {
    runFrom(starts.filter((e) => poolOf(e) === key));
    runFrom(
      all.filter(
        (e) =>
          !e.subprocessId && e.triggeredByEvent && isSubprocessType(e.type) && poolOf(e) === key
      )
    );
  }
  // Whatever no start event reaches: top-level elements first, then leftovers inside subprocesses.
  reached = false;
  for (const level of [(e: El) => !e.subprocessId, () => true]) {
    for (const e of all.filter((x) => !byId.has(x.id) && level(x))) {
      stack.push({ kind: 'node', id: e.id, enter: { kind: 'unreached' } });
      run();
    }
  }

  // Ways out, once every step has its number: a target on the path to this step is a loop.
  const onPath = (from: string, target: string) => {
    for (
      let id: string | undefined = from, n = 0;
      id !== undefined && n <= entries.length;
      n += 1
    ) {
      if (id === target) return true;
      id = parentOf.get(id);
    }
    return false;
  };
  for (const entry of entries) {
    const el = ix.els.get(entry.id)!;
    const linkTo = (f: { to: string; label?: string }, boundary?: string): JourneyLink[] => {
      const target = byId.get(f.to);
      if (!target) return [];
      const kind: JourneyLink['kind'] = onPath(entry.id, f.to)
        ? 'back'
        : target.number < entry.number
          ? 'join'
          : 'next';
      return [{ to: f.to, label: f.label ?? '', kind, ...(boundary ? { boundary } : {}) }];
    };
    // The exits of its boundary events come last, so a target shared with the main flow is still named here.
    entry.links = [
      ...outsOf(ix, el).flatMap((f) => linkTo(f)),
      ...ix.boundariesOf(el.id).flatMap((b) => ix.outOf(b.id).flatMap((f) => linkTo(f, b.id))),
    ];
  }
  return { entries, byId };
}

export interface JourneyLists {
  /** Requirement lines in the order they print on a card: functional, screens, rules, interfaces, events and exceptions. */
  items: readonly DocItem[];
  /** Business rule items; the ones that point at no step stay with the caller. */
  rules: readonly DocItem[];
  acceptance: readonly DocItem[];
  questions: readonly DocItem[];
  data: readonly DocItem[];
  screens: readonly ScreenTable[];
  ruleTables: readonly RuleTable[];
}

export interface GroupedJourney {
  steps: DocStep[];
  /** Business rule items that belong to no step. */
  restRules: DocItem[];
}

const clean = (text: string | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

/**
 * Hangs the items on the steps by their first ref (a boundary event counts for its host, a decision
 * for the first Business Rule Task that uses it). Acceptance criteria and open questions stay in their
 * sections; the card lists their ids. An unnamed event or merge with nothing on it is left out.
 */
export function groupSteps(
  graph: RichGraph,
  lang: DocLang,
  journey: Journey,
  lists: JourneyLists,
  words: TableWords
): GroupedJourney {
  const ix = indexGraph(graph);
  const text = GRAPH_TEXT[lang];
  const say = (key: keyof (typeof JOURNEY_TEXT)['en'], vars?: Record<string, string | number>) =>
    fill(JOURNEY_TEXT[lang][key], vars);
  const lanes = new Map((graph.lanes ?? []).map((l) => [l.id, l]));

  const nameOf = (e: El) => clean(e.name) || clean(e.label);
  const titleOf = (e: El) => nameOf(e) || text['text.unnamed'];
  const typeOf = (e: El) => {
    const key = `type.${e.type}` as GraphTextKey;
    const label = key in text ? text[key] : e.type;
    const def = `def.${e.eventDefinition ?? 'none'}` as GraphTextKey;
    return e.eventDefinition && e.type !== 'bpmn:BoundaryEvent'
      ? fill(text['step.typeWithDef'], { type: label, def: text[def] })
      : label;
  };
  const laneOf = (e: El) => {
    const lane = e.laneId ? lanes.get(e.laneId) : undefined;
    return lane ? clean(lane.name) || text['text.unnamedLane'] : undefined;
  };

  const entryOf = (ref: string | undefined): JourneyEntry | undefined => {
    const el = ref ? ix.els.get(ref) : undefined;
    return el ? journey.byId.get(hostOf(ix, el).id) : undefined;
  };
  // A decision prints in the card of the first Business Rule Task that uses it (refs: decision, then its tasks).
  const decisionHome = new Map<string, string>();
  for (const item of lists.rules) {
    const [decision, task] = item.refs;
    if (decision && !entryOf(decision) && entryOf(task) && !decisionHome.has(decision))
      decisionHome.set(decision, entryOf(task)!.id);
  }
  const homeOf = (item: DocItem): string | undefined => {
    const ref = item.refs[0];
    return entryOf(ref)?.id ?? (ref ? decisionHome.get(ref) : undefined);
  };

  const placed = new Set<DocItem>();
  const itemsOf = new Map<string, DocItem[]>();
  const general: DocItem[] = [];
  const restRules: DocItem[] = [];
  const ruleSet = new Set(lists.rules);
  for (const item of lists.items) {
    const home = homeOf(item);
    if (home === undefined) {
      if (ruleSet.has(item)) restRules.push(item);
      else general.push(item);
      continue;
    }
    placed.add(item);
    (itemsOf.get(home) ?? itemsOf.set(home, []).get(home)!).push(item);
  }

  const dataOf = new Map<string, string[]>();
  for (const item of lists.data) {
    if (!item.reqId) continue;
    for (const ref of item.refs.slice(1)) {
      const home = entryOf(ref)?.id;
      if (home && !dataOf.get(home)?.includes(item.reqId))
        (dataOf.get(home) ?? dataOf.set(home, []).get(home)!).push(item.reqId);
    }
  }

  // An acceptance criterion belongs where its paths split: the step before its first decision.
  const scenariosOf = new Map<string, string[]>();
  for (const item of lists.acceptance) {
    if (!item.reqId || item.refs.length === 0) continue;
    const split = item.refs.findIndex((ref) => {
      const el = ix.els.get(ref);
      return !!el && DECISION_GATEWAYS.has(el.type) && ix.outOf(ref).length > 1;
    });
    const ref = split > 0 ? item.refs[split - 1] : item.refs[Math.max(split, 0)];
    const home = entryOf(ref)?.id;
    if (home) (scenariosOf.get(home) ?? scenariosOf.set(home, []).get(home)!).push(item.reqId);
  }
  const questionsOf = new Map<string, string[]>();
  for (const item of lists.questions) {
    const home = item.reqId ? entryOf(item.refs[0])?.id : undefined;
    if (home) (questionsOf.get(home) ?? questionsOf.set(home, []).get(home)!).push(item.reqId!);
  }

  // Which cards stay: an unnamed event or merge with one way out and nothing on it is not worth a card.
  const kept = journey.entries.filter((entry) => {
    const el = ix.els.get(entry.id)!;
    const empty =
      !itemsOf.has(entry.id) &&
      !dataOf.has(entry.id) &&
      !scenariosOf.has(entry.id) &&
      !questionsOf.has(entry.id);
    const plain = el.type.endsWith('Event') || el.type.endsWith('Gateway');
    return !(plain && !nameOf(el) && empty && entry.links.length === 1 && !entry.enter);
  });
  const number = new Map(kept.map((entry, i) => [entry.id, i + 1]));
  const titles = new Map(kept.map((entry) => [entry.id, titleOf(ix.els.get(entry.id)!)]));

  /** A dropped step points on to what follows it. */
  const resolve = (id: string): string | undefined => {
    const seen = new Set<string>();
    for (let at: string | undefined = id; at !== undefined && !seen.has(at);) {
      if (number.has(at)) return at;
      seen.add(at);
      at = journey.byId.get(at)?.links[0]?.to;
    }
    return undefined;
  };
  const target = (id: string) => `${number.get(id)}. ${titles.get(id)}`;

  const steps = kept.map<DocStep>((entry) => {
    const el = ix.els.get(entry.id)!;
    const own = uniqueText(itemsOf.get(entry.id) ?? []);
    const { items, tables } = placeTables(own, lists.screens, lists.ruleTables, words);
    const mine = number.get(entry.id)!;

    const lines: string[] = [];
    const outs = entry.links.filter((l) => !l.boundary).length;
    for (const link of entry.links) {
      const to = resolve(link.to);
      if (!to) continue;
      const kind = link.kind === 'next' && number.get(to)! <= mine ? 'back' : link.kind;
      const where =
        kind === 'back'
          ? say('target.back', { target: target(to) })
          : kind === 'join'
            ? say('target.join', { target: target(to) })
            : target(to);
      const boundary = link.boundary ? ix.els.get(link.boundary) : undefined;
      const line = boundary
        ? say('next.exception', { event: titleOf(boundary), target: where })
        : outs > 1 && link.label
          ? say('next.toIf', { label: clean(link.label), target: where })
          : outs > 1 && el.type === 'bpmn:ParallelGateway'
            ? say('next.parallel', { target: where })
            : say('next.to', { target: where });
      if (!lines.includes(line)) lines.push(line);
    }

    let via: string | undefined;
    const enter = entry.enter;
    const from = enter && enter.kind !== 'unreached' ? resolve(enter.from) : undefined;
    if (enter?.kind === 'unreached') via = say('via.unreached');
    else if (enter?.kind === 'exception' && from) {
      const boundary = ix.els.get(enter.boundary);
      via = say('via.exception', {
        event: boundary ? titleOf(boundary) : '',
        target: target(from),
      });
    } else if (enter?.kind === 'branch' && from)
      via = enter.parallel
        ? say('via.parallel', { target: target(from) })
        : enter.label
          ? say('via.branch', { target: target(from), label: clean(enter.label) })
          : say('via.split', { target: target(from) });

    const lane = laneOf(el);
    return {
      elementId: entry.id,
      number: mine,
      title: titles.get(entry.id)!,
      type: typeOf(el),
      ...(lane ? { lane } : {}),
      depth: entry.depth,
      ...(via ? { via } : {}),
      reqIds: [
        ...items.flatMap((i) => (i.reqId ? [i.reqId] : [])),
        ...(dataOf.get(entry.id) ?? []),
      ],
      items,
      tables,
      ...(lines.length > 0 ? { next: lines } : {}),
      scenarios: scenariosOf.get(entry.id) ?? [],
      questions: questionsOf.get(entry.id) ?? [],
    };
  });

  if (general.length > 0) {
    const items = uniqueText(general);
    steps.push({
      elementId: '',
      number: steps.length + 1,
      title: say('general.title'),
      type: '',
      depth: 0,
      reqIds: items.flatMap((i) => (i.reqId ? [i.reqId] : [])),
      items,
      tables: [] as DocTable[],
      scenarios: [],
      questions: [],
    });
  }
  return { steps, restRules };
}
