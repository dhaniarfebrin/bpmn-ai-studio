import { ARTIFACT_TYPES } from '../graphSchema';
import type { FormSpec } from '../forms/formSpec';
import type { RichGraph } from '../richGraphSchema';
import type { DocModel } from '../reqdoc/model';
import type { DecisionView } from './decisionScene';
import { nameOrType } from './notation';
import { buildRequirementScenario } from './requirements';
import {
  buildMessageScenes,
  buildScenes,
  emptyWalked,
  endOutcome,
  makeFormSampler,
  peerName,
  walkedBefore,
  type FormSampler,
  type IntroInfo,
} from './storyboard';
import {
  idsOf,
  indexGraph,
  isContainer,
  isGateway,
  traceEventSubprocess,
  traceScenario,
  type DecisionItem,
  type ExceptionItem,
  type GraphIndex,
  type Item,
} from './trace';
import type { Accent, DecisionInfo, Detail, El, Outcome, Scenario, ScenarioSet, Tr } from './types';

/** At most this many videos are offered; the dialog says how many were left out. */
export const MAX_SCENARIOS = 8;
/** Message flows narrated in the overview. */
const MAX_MESSAGES = 12;

export interface BuildOptions {
  detail: Detail;
  /** The day the sample form values are made for (a rehearsed demo gives the same values on the same day). */
  today: Date;
  /** BCP 47 tag for dates shown in forms. */
  locale: string;
  /** Decision tables by id; a Business Rule Task linked to one gets a rule scene. */
  decisions?: readonly DecisionView[];
  /** The requirements document; with it (the `withRequirements` option) the requirements video is offered too. */
  requirements?: DocModel | null;
}

const ACCENT_OF: Record<Outcome, Accent> = {
  ok: 'teal',
  rejoin: 'teal',
  loop: 'warn',
  fail: 'fail',
};

interface PoolGroup {
  poolId: string;
  name: string;
  start: El;
}

/** One group per process pool (or the whole diagram when nothing says otherwise), each with its first start event. */
function poolGroups(ix: GraphIndex, processName: string): PoolGroup[] {
  const groups = new Map<string, PoolGroup>();
  const pools = ix.graph.pools ?? [];
  for (const el of ix.graph.elements) {
    if (el.type !== 'bpmn:StartEvent' || el.subprocessId || el.triggeredByEvent) continue;
    const poolId = ix.poolOf(el) ?? '';
    if (groups.has(poolId)) continue;
    groups.set(poolId, {
      poolId,
      name: pools.find((p) => p.id === poolId)?.name || processName,
      start: el,
    });
  }
  return [...groups.values()];
}

function outcomeOfItems(items: Item[], tr: Tr): { outcome: Outcome; text: string } {
  const last = items[items.length - 1];
  if (last?.t === 'merge') {
    const name = nameOrType(last.target, tr);
    return last.mode === 'loopback'
      ? { outcome: 'loop', text: tr('video.outcome.loop', { name }) }
      : { outcome: 'rejoin', text: tr('video.outcome.rejoin', { name }) };
  }
  if (last?.t === 'step' && last.el.type === 'bpmn:EndEvent')
    return {
      outcome: endOutcome(last.el),
      text: tr('video.outcome.end', { name: nameOrType(last.el, tr) }),
    };
  if (last?.t === 'exception') return { outcome: 'fail', text: tr('video.outcome.stops') };
  return { outcome: 'ok', text: '' };
}

const stepNames = (items: Item[], tr: Tr): string[] =>
  items.flatMap((x) =>
    x.t === 'step' || x.t === 'decision'
      ? [nameOrType(x.el, tr)]
      : x.t === 'parallel'
        ? [tr('video.parallel.title')]
        : []
  );

const pathText = (names: string[]): string =>
  names.length > 3
    ? `${names.slice(0, 3).join(' > ')} > ... > ${names[names.length - 1]}`
    : names.join(' > ');

/**
 * Every video the diagram can give, in the order they are offered: one main scenario per process pool, the
 * message overview, then one alternative per branch the main path did not take, then one exception per boundary
 * event on the main path. `choices` maps a decision to the flow the user wants on the main path.
 */
export function buildScenarios(
  graph: RichGraph,
  forms: Readonly<Record<string, FormSpec>>,
  choices: Record<string, string>,
  tr: Tr,
  opts: BuildOptions
): ScenarioSet {
  const ix = indexGraph(graph);
  const sampler: FormSampler = makeFormSampler(forms, {
    tr,
    detail: opts.detail,
    today: opts.today,
    locale: opts.locale,
  });
  const processName = graph.process.name || tr('video.process.untitled');
  const lanes = (graph.lanes ?? []).map((l) => ({ id: l.id, name: l.name }));
  const groups = poolGroups(ix, processName);
  const decisions: DecisionInfo[] = [];
  const decisionMap = new Map((opts.decisions ?? []).map((d) => [d.id, d]));

  const mains: Scenario[] = [];
  const alts: Scenario[] = [];
  const exceptions: Scenario[] = [];
  const messages: Scenario[] = [];
  let altN = 0;
  let excN = 0;

  const finish = (s: Omit<Scenario, 'estSeconds'>): Scenario => ({
    ...s,
    estSeconds: +s.scenes.reduce((a, x) => a + x.dur, 0).toFixed(1),
  });

  groups.forEach((group, gi) => {
    const mainId = gi === 0 ? 'main' : `main${gi + 1}`;
    const title =
      groups.length > 1
        ? tr('video.scenario.mainOf', { pool: group.name })
        : tr('video.scenario.mainTitle');
    const items = traceScenario(ix, group.start.id, [], { choices });

    for (const it of items) {
      if (it.t !== 'decision') continue;
      decisions.push({
        id: it.el.id,
        name: nameOrType(it.el, tr),
        laneName: ix.laneName(it.el.laneId),
        branches: it.branches.map((b) => ({
          flowId: b.flowId,
          label: b.label,
          targetName: peerName(ix, b.targetId, tr),
        })),
        chosen: it.chosen,
      });
    }

    const end = outcomeOfItems(items, tr);
    sampler.reset();
    const intro: IntroInfo = {
      title: group.name,
      subtitle: tr('video.scenario.main'),
      description: graph.process.description ?? '',
      caption: tr('video.cap.intro.main', { name: group.name }),
      outcomeText: end.text,
    };
    mains.push(
      finish({
        id: mainId,
        group: 'main',
        title,
        outcome: end.outcome,
        outcomeText: end.text,
        accent: 'primary',
        scenes: buildScenes(items, {
          ix,
          tr,
          sampler,
          decisions: decisionMap,
          scenarioId: mainId,
          accent: 'primary',
          alt: false,
          walked: emptyWalked(),
          intro,
        }),
      })
    );

    const mainIds = items.flatMap((i) => idsOf(i));
    const tail = (idx: number) => {
      const before = new Set(items.slice(0, idx + 1).flatMap((x) => idsOf(x)));
      return { before, after: new Set(mainIds.filter((i) => !before.has(i))) };
    };
    const replayForms = (upto: number) => {
      sampler.reset();
      for (const x of items.slice(0, upto))
        if (x.t === 'step' && x.el.type === 'bpmn:UserTask') sampler.view(x.el.id);
    };
    const priorWalked = (upto: number) => {
      const prior = walkedBefore(items.slice(0, upto));
      const w = emptyWalked();
      w.el = new Set(prior.el);
      w.fl = prior.fl;
      return w;
    };

    // an alternative per branch of each main-path decision that the main path did not take
    items.forEach((it, idx) => {
      if (it.t !== 'decision') return;
      const { before, after } = tail(idx);
      for (const b of it.branches) {
        if (b.flowId === it.chosen) continue;
        replayForms(idx);
        const diverge: DecisionItem = { ...it, chosen: b.flowId };
        const run: Item[] = [
          diverge,
          ...traceScenario(ix, b.targetId, [b.flowId], {
            choices,
            stop: after,
            seen: new Set(before),
          }),
        ];
        const res = outcomeOfItems(run, tr);
        const accent = ACCENT_OF[res.outcome];
        const id = `alt${++altN}`;
        const name = nameOrType(it.el, tr);
        const branch = b.label || peerName(ix, b.targetId, tr);
        const question = tr('video.alt.question', { name, branch });
        const walked = priorWalked(idx);
        walked.el.delete(it.el.id);
        alts.push(
          finish({
            id,
            group: 'alt',
            title: `${name} > ${branch}`,
            question,
            outcome: res.outcome,
            outcomeText: res.text,
            accent,
            scenes: buildScenes(run, {
              ix,
              tr,
              sampler,
              decisions: decisionMap,
              scenarioId: id,
              accent,
              alt: true,
              walked,
              intro: {
                title: question,
                subtitle: tr('video.scenario.alt'),
                description:
                  items.slice(0, idx).length > 0
                    ? tr('video.alt.path', { path: pathText(stepNames(items.slice(0, idx), tr)) })
                    : '',
                caption: res.text ? `${question} ${res.text}` : question,
                outcomeText: res.text,
              },
            }),
          })
        );
      }
    });

    // an exception per boundary event of a task or subprocess on the main path
    items.forEach((it, idx) => {
      if (it.t !== 'step' && it.t !== 'enter') return;
      for (const boundary of ix.boundariesOf(it.el.id)) {
        replayForms(idx);
        const { before, after } = tail(idx);
        const out = ix.outOf(boundary.id)[0];
        const exc: ExceptionItem = { t: 'exception', el: boundary, host: it.el, via: [] };
        // a compensation boundary event points at its handler with an association, not a sequence flow
        const handler = out
          ? undefined
          : ix.els.get(
              ix.graph.flows.find((f) => f.kind === 'association' && f.from === boundary.id)?.to ??
                ''
            );
        const undo =
          boundary.eventDefinition === 'cancel' || boundary.eventDefinition === 'compensate';
        const run: Item[] = [
          exc,
          ...(out
            ? traceScenario(ix, out.to, [out.id], { choices, stop: after, seen: new Set(before) })
            : []),
          ...(handler?.isForCompensation ? [{ t: 'step' as const, el: handler, via: [] }] : []),
        ];
        const res = outcomeOfItems(run, tr);
        const accent = res.outcome === 'ok' || undo ? 'warn' : ACCENT_OF[res.outcome];
        const id = `exc${++excN}`;
        const host = nameOrType(it.el, tr);
        const question = tr('video.exception.question', { host, name: nameOrType(boundary, tr) });
        const walked = priorWalked(idx);
        exceptions.push(
          finish({
            id,
            group: 'exception',
            title: `${host} > ${nameOrType(boundary, tr)}`,
            question,
            outcome: res.outcome,
            outcomeText: res.text,
            accent,
            scenes: buildScenes(run, {
              ix,
              tr,
              sampler,
              decisions: decisionMap,
              scenarioId: id,
              accent,
              alt: true,
              walked,
              intro: {
                title: question,
                subtitle: tr('video.scenario.exception'),
                description:
                  idx > 0
                    ? tr('video.alt.path', { path: pathText(stepNames(items.slice(0, idx), tr)) })
                    : '',
                caption: res.text ? `${question} ${res.text}` : question,
                outcomeText: res.text,
              },
            }),
          })
        );
      }
    });
  });

  // an exception per event subprocess: what happens when its trigger fires, wherever the process is
  sampler.reset();
  for (const sub of graph.elements.filter((e) => isContainer(e) && e.triggeredByEvent)) {
    const run = traceEventSubprocess(ix, sub);
    const head = run[0];
    if (head?.t !== 'enter' || !head.event) continue;
    const trigger =
      head.event.start.name.trim() || sub.name.trim() || nameOrType(head.event.start, tr);
    const res = outcomeOfItems(run, tr);
    const id = `exc${++excN}`;
    const question = tr('video.evsub.question', { name: trigger });
    exceptions.push(
      finish({
        id,
        group: 'exception',
        title: nameOrType(sub, tr),
        question,
        outcome: res.outcome,
        outcomeText: res.text,
        accent: 'warn',
        scenes: buildScenes(run, {
          ix,
          tr,
          sampler,
          decisions: decisionMap,
          scenarioId: id,
          accent: 'warn',
          alt: true,
          walked: emptyWalked(),
          intro: {
            title: question,
            subtitle: tr('video.scenario.exception'),
            description: tr(
              head.event.interrupting ? 'video.evsub.interrupting' : 'video.evsub.parallel',
              { name: nameOrType(sub, tr) }
            ),
            caption: res.text ? `${question} ${res.text}` : question,
            outcomeText: res.text,
          },
        }),
      })
    );
  }

  // the message overview: the only scenario when no pool has a process of its own
  const flows = ix.msg.slice(0, MAX_MESSAGES);
  const overflow = ix.msg.slice(MAX_MESSAGES);
  if (ix.msg.length > 0) {
    messages.push(
      finish({
        id: 'messages',
        group: 'messages',
        title: tr('video.scenario.messagesTitle'),
        outcome: 'ok',
        outcomeText: tr('video.outcome.messages', { n: ix.msg.length }),
        accent: 'primary',
        scenes: buildMessageScenes(flows, {
          ix,
          tr,
          sampler,
          decisions: decisionMap,
          scenarioId: 'messages',
          accent: 'primary',
          alt: false,
          walked: emptyWalked(),
          intro: {
            title: processName,
            subtitle: tr('video.scenario.messages'),
            description: graph.process.description ?? '',
            caption: tr('video.cap.intro.messages', { n: ix.msg.length }),
          },
        }),
      })
    );
  }

  const all: Scenario[] = [...mains, ...messages, ...alts, ...exceptions];
  const requirements = opts.requirements
    ? buildRequirementScenario(opts.requirements, tr, processName)
    : null;
  // the requirements video is one extra offer, never one of the cap's eight
  const scenarios = [...all.slice(0, MAX_SCENARIOS), ...(requirements ? [requirements] : [])];

  // never silently dropped: what no scenario lights up is named (quiet merge gateways are not worth a line)
  const lit = new Set(all.flatMap((s) => s.scenes.flatMap((x) => x.hl)));
  const unreached = graph.elements
    .filter(
      (el) =>
        !ARTIFACT_TYPES[el.type] &&
        !lit.has(el.id) &&
        !(isGateway(el) && ix.outOf(el.id).length <= 1)
    )
    .map((el) => ({ id: el.id, name: nameOrType(el, tr) }));
  for (const m of overflow)
    unreached.push({ id: m.id, name: tr('video.msg.unnamedFlow', { id: m.id }) });

  return {
    scenarios,
    decisions,
    unreached,
    omitted: Math.max(0, all.length - MAX_SCENARIOS),
    lanes,
    processName,
  };
}
