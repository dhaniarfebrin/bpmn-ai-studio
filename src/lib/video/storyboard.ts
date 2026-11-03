import { sampleValues } from '@/features/forms/walkSample';
import { readLink } from '../dmn/decisionLink';
import { graphTarget } from '../graphTarget';
import { ruleScene, type DecisionView } from './decisionScene';
import { hiddenFieldIds, type FormValue, type FormValues } from '../forms/formConditions';
import { isLayoutKind, type Field, type FormSpec } from '../forms/formSpec';
import type { RichGraphFlow } from '../richGraphSchema';
import {
  captionFor,
  labelFor,
  multiOf,
  nameOrType,
  notationChips,
  timerPhrase,
  timerWords,
} from './notation';
import { FORM_POP_LAG, FORM_START, FORM_STEP, FORM_TYPE_LAG, MAX_TRACKS } from './layout';
import { flowsOf, idsOf, type GraphIndex, type Item } from './trace';
import type {
  Accent,
  Chip,
  Cue,
  Detail,
  El,
  FieldView,
  MessageRef,
  Scene,
  SceneKind,
  Tr,
} from './types';

/**
 * Turns the items of a trace into scenes: what is lit, what the card shows, how long it lasts, the data caption
 * and the sound cues. Pure and deterministic; all text goes through `tr`.
 */

export const SHOWN_FIELDS: Record<Detail, number> = { summary: 4, full: 8 };

// ---------- the sample values a form shows ----------

export interface FormView {
  fields: FieldView[];
  more: number;
  total: number;
}

/** Fills each form from the field alone, carrying what earlier forms collected into display fields. */
export interface FormSampler {
  reset: () => void;
  has: (taskId: string) => boolean;
  view: (taskId: string) => FormView | null;
}

export function makeFormSampler(
  forms: Readonly<Record<string, FormSpec>>,
  opts: { tr: Tr; detail: Detail; today: Date; locale: string }
): FormSampler {
  let collected: FormValues = {};
  const { tr, today, locale } = opts;
  const max = SHOWN_FIELDS[opts.detail];

  const show = (field: Field, value: FormValue): string => {
    if (field.kind === 'file') return tr('video.file.sample');
    if (value === undefined || value === null || value === '') return '';
    if (typeof value === 'boolean') return tr(value ? 'video.yes' : 'video.no');
    const label = (v: string) => field.options?.find((o) => o.value === v)?.label ?? v;
    if (Array.isArray(value)) return value.map(label).join(', ');
    if (field.kind === 'date') {
      const date = new Date(`${String(value)}T00:00:00Z`);
      return Number.isNaN(date.getTime())
        ? String(value)
        : date.toLocaleDateString(locale, {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
            timeZone: 'UTC',
          });
    }
    if (field.kind === 'number' || field.kind === 'currency')
      return `${field.prefix ? `${field.prefix} ` : ''}${value}${field.suffix ? ` ${field.suffix}` : ''}`;
    return typeof value === 'string' ? label(value) : String(value);
  };

  return {
    reset: () => {
      collected = {};
    },
    has: (taskId) => !!forms[taskId] && forms[taskId].fields.some((f) => !isLayoutKind(f.kind)),
    view: (taskId) => {
      const form = forms[taskId];
      if (!form) return null;
      const values = sampleValues(form, collected, today);
      const hidden = hiddenFieldIds(form.fields, values);
      const visible = form.fields.filter((f) => !hidden.has(f.id) && !isLayoutKind(f.kind));
      for (const f of visible)
        if (f.kind !== 'display' && values[f.key] !== undefined) collected[f.key] = values[f.key];
      const all = visible.map((f) => ({
        key: f.key,
        kind: f.kind,
        label: f.label,
        required: !!f.required,
        value: show(f, values[f.key]),
      }));
      return { fields: all.slice(0, max), more: Math.max(0, all.length - max), total: all.length };
    },
  };
}

// ---------- scenes ----------

export interface Walked {
  el: Set<string>;
  fl: Set<string>;
  altEl: Set<string>;
  altFl: Set<string>;
}

export const emptyWalked = (): Walked => ({
  el: new Set(),
  fl: new Set(),
  altEl: new Set(),
  altFl: new Set(),
});

export interface IntroInfo {
  title: string;
  subtitle: string;
  description: string;
  caption: string;
  outcomeText?: string;
}

export interface StoryCtx {
  ix: GraphIndex;
  tr: Tr;
  sampler: FormSampler;
  scenarioId: string;
  accent: Accent;
  /** An alternative or an exception: what it walks is drawn in its accent, not as main-path green. */
  alt: boolean;
  walked: Walked;
  intro: IntroInfo;
  /** The role shown when the scenario's elements have none (a pool without lanes). */
  fallbackLanes?: string[];
  /** Decision tables by decision id; a Business Rule Task linked to one gets a rule scene. */
  decisions?: ReadonlyMap<string, DecisionView>;
}

const SHORT = 3.2;

function chipsOf(el: El, tr: Tr): Chip[] {
  const a = el.attributes ?? {};
  const chips: Chip[] = [];
  if (a.assignee) chips.push({ k: tr('video.chip.assignee'), v: a.assignee });
  if (a.duration) chips.push({ k: tr('video.chip.due'), v: timerWords(a.duration, tr) });
  if (a.system) chips.push({ k: tr('video.chip.system'), v: a.system });
  if (a.outputs?.length) chips.push({ k: tr('video.chip.outputs'), v: a.outputs.join(', ') });
  const rule = el.ext?.props?.['camunda:decisionRef'];
  if (typeof rule === 'string' && rule) chips.push({ k: tr('video.chip.rule'), v: rule });
  return [...chips, ...notationChips(el, tr)];
}

const FAIL_WORDS = /not passed|reject|fail|cancel|declin|denied|ditolak|gagal|tidak lulus|batal/i;

// `cancel` is left out and wins over the name regex: a cancel end inside a transaction is an expected path.
const FAIL_DEFS = new Set(['error', 'escalation', 'terminate']);

/** The event definition decides first (language-free); the name regex is only a fallback for plain ends. */
const outcomeOf = (el: El): 'ok' | 'fail' => {
  if (el.eventDefinition === 'cancel') return 'ok';
  return (el.eventDefinition && FAIL_DEFS.has(el.eventDefinition)) || FAIL_WORDS.test(el.name ?? '') ? 'fail' : 'ok';
};

/** The caption with a closing full stop when it has no end punctuation, so a second sentence can follow it. */
const endSentence = (text: string): string => (/[.!?…]$/.test(text.trim()) ? text : `${text}.`);

/** Name of a message peer (pool, participant or element); never the raw id. */
export function peerName(ix: GraphIndex, id: string, tr: Tr): string {
  const el = ix.els.get(id);
  if (el) return nameOrType(el, tr);
  const named = ix.nameOf(id);
  return named && named !== id ? named : tr('video.peer.unnamed');
}

/** Outcome of the end element of a trace (used by the scenarios for the chip and the colour). */
export const endOutcome = outcomeOf;

export const EMPTY_BASE = {
  chips: [] as Chip[],
  msgIn: [] as MessageRef[],
  msgOut: [] as MessageRef[],
  flows: [] as { id: string; delay?: number }[],
  laneIds: [] as string[],
  hl: [] as string[],
};

/** The label of a message flow, else the name of the message it carries, else "a message". */
export const messageName = (ix: GraphIndex, flow: RichGraphFlow, tr: Tr): string =>
  flow.label?.trim() ||
  ix.graph.messages?.find((m) => m.id === flow.ref)?.name.trim() ||
  tr('video.msg.unnamed');

export function buildScenes(items: Item[], ctx: StoryCtx): Scene[] {
  const { ix, tr, sampler, walked, accent } = ctx;
  const scenes: Scene[] = [];
  const snap = () => ({
    walkedEl: [...walked.el],
    walkedFlow: [...walked.fl],
    altEl: [...walked.altEl],
    altFlow: [...walked.altFl],
  });
  const mark = (hl: string[], fl: string[]) => {
    const E = ctx.alt ? walked.altEl : walked.el;
    const F = ctx.alt ? walked.altFl : walked.fl;
    hl.forEach((i) => E.add(i));
    fl.forEach((i) => F.add(i));
  };
  const lane = (id?: string) => ix.laneName(id);
  /** The subprocess an element sits in, so its scene is framed. */
  const frameOf = (elId?: string): { frameId?: string; frameName?: string } => {
    const owner = elId ? ix.els.get(elId)?.subprocessId : undefined;
    const container = owner ? ix.els.get(owner) : undefined;
    return container ? { frameId: container.id, frameName: nameOrType(container, tr) } : {};
  };
  const push = (
    kind: SceneKind,
    id: string,
    s: Partial<Scene> & Pick<Scene, 'title' | 'kindLabel' | 'dur' | 'caption' | 'cues'>
  ) => {
    const scene: Scene = {
      ...EMPTY_BASE,
      ...snap(),
      id: `${ctx.scenarioId}:${id}`,
      kind,
      accent,
      pos: { i: 0, n: 0 },
      ...frameOf(s.elId),
      ...s,
    };
    scenes.push(scene);
    mark(
      scene.hl,
      scene.flows.map((f) => f.id)
    );
  };
  const msgsOf = (el: El) => ({
    msgOut: ix.msg
      .filter((m) => m.from === el.id)
      .map((m) => ({ flowId: m.id, name: messageName(ix, m, tr), peer: peerName(ix, m.to, tr) })),
    msgIn: ix.msg
      .filter((m) => m.to === el.id)
      .map((m) => ({ flowId: m.id, name: messageName(ix, m, tr), peer: peerName(ix, m.from, tr) })),
  });

  push('intro', 'intro', {
    title: ctx.intro.title,
    subtitle: ctx.intro.subtitle,
    kindLabel: ctx.intro.subtitle,
    description: ctx.intro.description,
    outcomeText: ctx.intro.outcomeText,
    dur: 3.6,
    caption: ctx.intro.caption,
    cues: [
      { t: 0.3, kind: 'whoosh' },
      { t: 1.1, kind: 'pop' },
      { t: 1.4, kind: 'pop' },
    ],
  });

  for (const it of items) {
    if (it.t === 'merge') {
      const loop = it.mode === 'loopback';
      const target = nameOrType(it.target, tr);
      push('merge', 'merge', {
        elId: it.target.id,
        hl: [it.target.id],
        laneIds: it.target.laneId ? [it.target.laneId] : [],
        flows: it.via.map((id) => ({ id })),
        title: tr(loop ? 'video.merge.loopTitle' : 'video.merge.rejoinTitle', { name: target }),
        subtitle: tr(loop ? 'video.merge.loopBody' : 'video.merge.rejoinBody', { name: target }),
        kindLabel: tr(loop ? 'video.kind.loop' : 'video.kind.rejoin'),
        mergeMode: it.mode,
        targetName: target,
        dur: SHORT,
        caption: tr(loop ? 'video.cap.loop' : 'video.cap.rejoin', { name: target }),
        cues: [
          { t: 0.1, kind: 'whoosh' },
          { t: 1.4, kind: 'pop' },
        ],
      });
      continue;
    }

    if (it.t === 'enter') {
      const name = nameOrType(it.el, tr);
      const ev = it.event;
      const parent = it.el.subprocessId ? ix.els.get(it.el.subprocessId) : undefined;
      const host = parent
        ? nameOrType(parent, tr)
        : ix.graph.process.name || tr('video.process.untitled');
      push('enter', `enter:${it.el.id}`, {
        elId: it.el.id,
        hl: [it.el.id],
        laneIds: it.el.laneId ? [it.el.laneId] : [],
        laneId: it.el.laneId,
        flows: it.via.map((id) => ({ id })),
        frameId: it.el.id,
        frameName: name,
        title: ev ? name : tr('video.enter.title', { name }),
        subtitle: ev
          ? tr(ev.interrupting ? 'video.enter.evInterrupt' : 'video.enter.evParallel', { host })
          : tr('video.enter.body', { name, n: it.size }),
        kindLabel: labelFor(it.el, tr),
        innerCount: it.size,
        interrupting: ev?.interrupting,
        dur: 3.6,
        caption: ev
          ? tr(ev.interrupting ? 'video.cap.enterEvInterrupt' : 'video.cap.enterEvParallel', {
              name,
              trigger: nameOrType(ev.start, tr),
              host,
            })
          : tr('video.cap.enter', { name, n: it.size }),
        cues: [
          { t: 0.1, kind: 'whoosh' },
          { t: 1.2, kind: 'pop' },
          { t: 1.5, kind: 'pop' },
        ],
      });
      continue;
    }

    if (it.t === 'leave') {
      const name = nameOrType(it.el, tr);
      push('leave', `leave:${it.el.id}`, {
        elId: it.el.id,
        hl: [it.el.id],
        laneIds: it.el.laneId ? [it.el.laneId] : [],
        laneId: it.el.laneId,
        flows: [],
        frameId: it.el.id,
        frameName: name,
        title: tr('video.leave.title', { name }),
        subtitle: tr('video.leave.body', { name }),
        kindLabel: labelFor(it.el, tr),
        dur: 2.8,
        caption: tr('video.cap.leave', { name }),
        cues: [
          { t: 0.1, kind: 'whoosh' },
          { t: 1.3, kind: 'chime' },
        ],
      });
      continue;
    }

    if (it.t === 'jump') {
      const link = it.from.linkName ?? '';
      const to = nameOrType(it.to, tr);
      push('jump', `jump:${it.from.id}`, {
        elId: it.from.id,
        hl: [it.from.id, it.to.id],
        laneIds: [...new Set([it.from.laneId, it.to.laneId].filter((x): x is string => !!x))],
        laneId: it.from.laneId,
        flows: it.via.map((id) => ({ id })),
        title: tr('video.jump.title', { name: link }),
        subtitle: tr('video.jump.body', { from: nameOrType(it.from, tr), to }),
        kindLabel: tr('video.kind.jump'),
        chips: [{ k: tr('video.chip.link'), v: link }],
        jump: { from: it.from.id, to: it.to.id, name: link },
        dur: 3.8,
        caption: tr('video.cap.jump', { name: link, to }),
        cues: [
          { t: 0.1, kind: 'whoosh' },
          { t: 1.3, kind: 'whoosh', d: 0.5 },
          { t: 2.6, kind: 'pop' },
        ],
      });
      continue;
    }

    if (it.t === 'exception') {
      const undo = it.el.eventDefinition === 'cancel' || it.el.eventDefinition === 'compensate';
      const name = nameOrType(it.el, tr);
      const host = nameOrType(it.host, tr);
      push('exception', it.el.id, {
        elId: it.el.id,
        hl: [it.host.id, it.el.id],
        laneIds: it.host.laneId ? [it.host.laneId] : [],
        laneId: it.host.laneId,
        flows: it.via.map((id) => ({ id })),
        title: name,
        subtitle: tr('video.exception.body', { host }),
        kindLabel: labelFor(it.el, tr),
        chips:
          it.el.eventDefinition === 'timer' && it.el.timer
            ? [{ k: tr('video.chip.after'), v: timerPhrase(it.el.timer, tr) }]
            : undo
              ? [{ k: tr('video.chip.undo'), v: tr('video.chip.compensation') }]
              : [],
        undo,
        dur: 4,
        caption:
          endSentence(captionFor(it.el, tr, { lane: lane(it.host.laneId) })) +
          ' ' +
          tr('video.cap.exception', { host }),
        cues: [
          { t: 0.1, kind: 'whoosh' },
          { t: 1.2, kind: 'pop' },
          { t: 2.0, kind: 'ding' },
        ],
      });
      continue;
    }

    if (it.t === 'decision') {
      const chosen = it.branches.find((b) => b.flowId === it.chosen);
      const pick = chosen?.label || (chosen ? peerName(ix, chosen.targetId, tr) : '');
      const name = nameOrType(it.el, tr);
      push('decision', it.el.id, {
        elId: it.el.id,
        hl: [it.el.id],
        laneIds: it.el.laneId ? [it.el.laneId] : [],
        laneId: it.el.laneId,
        title: it.wait ? tr('video.wait.title') : name,
        kindLabel: tr(it.wait ? 'video.kind.wait' : 'video.kind.decision'),
        branches: it.branches.map((b) => ({
          flowId: b.flowId,
          label: b.label,
          targetName: peerName(ix, b.targetId, tr),
        })),
        chosen: it.chosen,
        reasonText: tr(it.wait ? 'video.wait.reason' : 'video.decision.reason', { branch: pick }),
        flows: it.via.map((id) => ({ id })),
        dur: 3.8,
        caption: tr(it.wait ? 'video.cap.wait' : 'video.cap.decision', {
          lane: lane(it.el.laneId),
          name,
          branch: pick,
        }),
        cues: [
          { t: 0.1, kind: 'whoosh' },
          { t: 0.9, kind: 'pop' },
          { t: 1.15, kind: 'pop' },
          { t: 2.3, kind: 'chime' },
        ],
      });
      continue;
    }

    if (it.t === 'parallel') {
      const allTracks = it.branches
        .filter((b) => b.items.length > 0)
        .map((b, i) => ({
          laneName: lane(b.items[0].el.laneId),
          names: b.items.map((x) => nameOrType(x.el, tr)),
          at: 0.9 + i * 0.15,
          dur: 1.2 + b.items.length * 1.1,
        }));
      // the card shows MAX_TRACKS rows; the subtitle, caption and dings count what is shown
      const tracks = allTracks.slice(0, MAX_TRACKS);
      const hl = idsOf(it);
      const flows = [
        ...it.via.map((id) => ({ id, delay: 0 })),
        ...it.branches.flatMap((b) =>
          b.items.flatMap((x) => x.via.map((id) => ({ id, delay: 0.55 })))
        ),
      ];
      const laneIds = [
        ...new Set(
          it.branches.flatMap((b) => b.items.flatMap((x) => (x.el.laneId ? [x.el.laneId] : [])))
        ),
      ];
      const lastEnd = Math.max(1, ...tracks.map((t) => t.at + t.dur));
      const lanesText = [...new Set(tracks.map((t) => t.laneName).filter(Boolean))].join(', ');
      push('parallel', it.el.id, {
        elId: it.el.id,
        hl,
        laneIds,
        flows,
        title: tr('video.parallel.title'),
        subtitle: tr('video.parallel.sub', { n: tracks.length }),
        kindLabel: tr('video.kind.parallel'),
        tracks,
        moreTracks: allTracks.length - tracks.length,
        dur: Math.max(8, lastEnd + 2.2),
        caption: tr('video.cap.parallel', { n: tracks.length, lanes: lanesText }),
        cues: [
          { t: 0.1, kind: 'whoosh' },
          { t: 0.7, kind: 'pop' },
          { t: 0.85, kind: 'pop' },
          { t: 1.0, kind: 'pop' },
          ...tracks.map((t) => ({ t: t.at + t.dur, kind: 'ding' as const })),
          { t: lastEnd + 0.4, kind: 'chime' },
        ],
      });
      continue;
    }

    // a plain step
    const el = it.el;
    const { msgOut, msgIn } = msgsOf(el);
    const flows = it.via.map((id) => ({ id }));
    const base = {
      elId: el.id,
      hl: [el.id],
      laneIds: el.laneId ? [el.laneId] : [],
      laneId: el.laneId,
      flows,
      title: nameOrType(el, tr),
    };
    const link =
      el.type === 'bpmn:BusinessRuleTask' ? readLink(el, graphTarget(ix.graph)) : undefined;
    const view = link ? ctx.decisions?.get(link.decisionId) : undefined;
    const rule = view ? ruleScene(el, view, tr, lane(el.laneId)) : null;
    // a form whose fields are all hidden by its rules has nothing to show: it plays as a plain step
    const form =
      el.type === 'bpmn:UserTask' && sampler.has(el.id) ? sampler.view(el.id) : undefined;
    if (rule) {
      push('rule', el.id, {
        ...base,
        kindLabel: rule.kindLabel,
        subtitle: rule.subtitle,
        chips: rule.chips,
        rule: rule.rule,
        dur: rule.dur,
        caption: rule.caption,
        cues: rule.cues,
      });
    } else if (el.type === 'bpmn:StartEvent') {
      push('start', el.id, {
        ...base,
        kindLabel: tr('video.kind.start'),
        msgIn,
        chips: msgIn.map((m) => ({
          k: tr('video.chip.triggered'),
          v: tr('video.chip.msgFrom', { name: m.name, from: m.peer }),
        })),
        dur: 3.6,
        caption: tr(msgIn[0] ? 'video.cap.startMsg' : 'video.cap.start', {
          lane: lane(el.laneId),
          name: nameOrType(el, tr),
          msg: msgIn[0]?.name ?? '',
          from: msgIn[0]?.peer ?? '',
        }),
        cues: [
          { t: 0.1, kind: 'whoosh' },
          { t: 1.2, kind: 'pop' },
        ],
      });
    } else if (el.type === 'bpmn:EndEvent') {
      const outcome = outcomeOf(el);
      push('end', el.id, {
        ...base,
        kindLabel: tr(outcome === 'fail' ? 'video.kind.endFail' : 'video.kind.end'),
        outcome,
        terminate: el.eventDefinition === 'terminate',
        dur: 3.8,
        caption: tr(outcome === 'fail' ? 'video.cap.endFail' : 'video.cap.end', {
          name: nameOrType(el, tr),
        }),
        cues: [
          { t: 0.1, kind: 'whoosh' },
          { t: 1.3, kind: outcome === 'fail' ? 'pop' : 'chime' },
        ],
      });
    } else if (form && form.fields.length > 0) {
      const dur = 2.2 + form.fields.length * 0.75;
      const cues: Cue[] = [{ t: 0.1, kind: 'whoosh' }];
      form.fields.forEach((f, k) => {
        const start = FORM_START + k * FORM_STEP;
        const a = start + FORM_POP_LAG;
        cues.push({ t: a, kind: 'pop' });
        if (['text', 'date', 'select', 'textarea', 'number', 'currency'].includes(f.kind))
          for (let c = 0; c < 5; c++)
            cues.push({ t: start + FORM_TYPE_LAG + c * 0.08, kind: 'click' });
      });
      cues.push({ t: dur - 0.6, kind: 'ding' });
      push('form', el.id, {
        ...base,
        kindLabel: tr('video.kind.form'),
        chips: chipsOf(el, tr),
        multi: multiOf(el) ? { mode: multiOf(el)! } : undefined,
        formFields: form.fields,
        moreFields: form.more,
        totalFields: form.total,
        dur,
        caption: captionFor(el, tr, { lane: lane(el.laneId), formFields: form.total }),
        cues,
      });
    } else {
      const manual = el.type === 'bpmn:ManualTask';
      const userish = el.type === 'bpmn:UserTask' || el.type === 'bpmn:Task';
      const timer = el.eventDefinition === 'timer' && el.timer ? timerPhrase(el.timer, tr) : '';
      const cues: Cue[] = [
        { t: 0.1, kind: 'whoosh' },
        { t: 1.0, kind: 'tick' },
        { t: 2.2, kind: 'ding' },
      ];
      // the envelope leaves at 1.5 s (renderer.ts, drawDiagram)
      if (msgOut[0]) cues.push({ t: 1.5, kind: 'whoosh', d: 0.5 });
      push('auto', el.id, {
        ...base,
        kindLabel: labelFor(el, tr),
        subtitle:
          timer ||
          tr(manual ? 'video.body.manual' : userish ? 'video.body.user' : 'video.body.auto'),
        chips: chipsOf(el, tr),
        multi: multiOf(el) ? { mode: multiOf(el)! } : undefined,
        msgOut,
        msgIn,
        dur: msgOut[0] ? 4.8 : SHORT,
        caption: captionFor(el, tr, {
          lane: lane(el.laneId),
          sends: msgOut[0] ? `${msgOut[0].name} -> ${msgOut[0].peer}` : undefined,
        }),
        cues,
      });
    }
  }

  // "Step i of n" counts the scenes that sit on an element.
  const stepLike = scenes.filter((s) => s.elId);
  scenes.forEach((s) => {
    s.pos = { i: stepLike.indexOf(s) + 1, n: stepLike.length };
  });
  return scenes;
}

/** Flows and elements a main-path prefix walked, for an alternative that diverges from it. */
export function walkedBefore(prefix: Item[]): { el: Set<string>; fl: Set<string> } {
  const el = new Set(prefix.flatMap((i) => idsOf(i)));
  const fl = new Set(prefix.flatMap((i) => flowsOf(i)));
  return { el, fl };
}

/** The overview scenario of a collaboration: one scene per message flow, an envelope travelling between the parties. */
export function buildMessageScenes(flows: RichGraphFlow[], ctx: StoryCtx): Scene[] {
  const { ix, tr } = ctx;
  const scenes: Scene[] = [];
  scenes.push({
    ...EMPTY_BASE,
    walkedEl: [],
    walkedFlow: [],
    altEl: [],
    altFlow: [],
    id: `${ctx.scenarioId}:intro`,
    kind: 'intro',
    accent: ctx.accent,
    pos: { i: 0, n: 0 },
    title: ctx.intro.title,
    subtitle: ctx.intro.subtitle,
    kindLabel: ctx.intro.subtitle,
    description: ctx.intro.description,
    dur: 3.6,
    caption: ctx.intro.caption,
    cues: [
      { t: 0.3, kind: 'whoosh' },
      { t: 1.1, kind: 'pop' },
    ],
  });
  for (const m of flows) {
    const name = messageName(ix, m, tr);
    const from = peerName(ix, m.from, tr);
    const to = peerName(ix, m.to, tr);
    scenes.push({
      ...EMPTY_BASE,
      walkedEl: [],
      walkedFlow: [],
      altEl: [],
      altFlow: [],
      id: `${ctx.scenarioId}:msg:${m.id}`,
      kind: 'message',
      accent: ctx.accent,
      elId: m.id,
      hl: [m.from, m.to],
      msgOut: [{ flowId: m.id, name, peer: to }],
      title: name,
      subtitle: tr('video.message.route', { from, to }),
      kindLabel: tr('video.kind.message'),
      dur: 4.4,
      caption: tr('video.cap.message', { name, from, to }),
      cues: [
        { t: 0.1, kind: 'whoosh' },
        { t: 0.6, kind: 'whoosh', d: 0.5 },
        { t: 3.0, kind: 'ding' },
      ],
      pos: { i: 0, n: 0 },
    });
  }
  const stepLike = scenes.filter((s) => s.elId);
  scenes.forEach((s) => {
    s.pos = { i: stepLike.indexOf(s) + 1, n: stepLike.length };
  });
  return scenes;
}
