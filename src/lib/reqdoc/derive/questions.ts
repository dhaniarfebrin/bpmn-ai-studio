import type { EngineIssue } from '../../engineLint/engineLint';
import type { DmnIssue } from '../../dmn/dmnValidate';
import type { LinkIssue } from '../../dmn/decisionLink';
import { placeholderItems } from '../../enginePlaceholders';
import type { FormIssue } from '../../forms/formValidate';
import { isSequenceFlow } from '../../graphTopology';
import type { RichGraph, RichGraphElement } from '../../richGraphSchema';
import { validateGraphSemantics } from '../../semanticValidate';
import type { DocItem, DocLang } from '../model';
import { fill, phrase } from '../templates/text';
import {
  NFR_CHARACTERISTICS,
  QUESTION_TEXT,
  type QuestionTextKey,
} from './questions.text';

/**
 * Open questions and the non-functional checklist of the requirements document. Everything here
 * is a "to confirm" item: code finds what the diagram, forms and decisions leave open and asks;
 * it never answers, and never writes a number, a system or a deadline. The caller gives each item
 * its printed id with `assignIds(registry, 'Q' | 'NFR', keys)` over `sourceKey`, in list order.
 * Pure: no storage, no model call, and no check is run here except the two that only read the
 * graph (semantic rules, placeholders). Form, link, DMN and engine results come in as inputs.
 */

export interface SourcedItem {
  /** Stable key of what the item is about, for the id registry. Unique within one call. */
  sourceKey: string;
  item: DocItem;
}

export interface QuestionInput {
  graph: RichGraph;
  lang: DocLang;
  /** `validateForms` result. Absent: no form question. */
  formIssues?: readonly FormIssue[];
  /** Ids of the User Tasks that have a form. Absent: forms were not looked at, so no "no form" question. */
  formTaskIds?: readonly string[];
  /** `linkIssues` result. */
  linkIssues?: readonly LinkIssue[];
  /** DMN validation result (`validateDmnXml`). */
  dmnIssues?: readonly DmnIssue[];
  /** Engine lint result (`lintDefinitions`). Only `error` and `warn` are asked about. */
  engineIssues?: readonly EngineIssue[];
}

/** Longest list of names written into one sentence; the rest is counted. */
const MAX_LISTED = 5;

const SPLIT_GATEWAYS = new Set([
  'bpmn:ExclusiveGateway',
  'bpmn:InclusiveGateway',
  'bpmn:ComplexGateway',
]);

/** A number, a comparison word or a unit of time: the question of the gateway carries a threshold. */
const QUANTITY =
  /\d|\b(more|less|over|under|above|below|exceeds?|at least|at most|days?|weeks?|months?|hours?|lebih|kurang|di atas|di bawah|minimal|maksimal|melebihi|hari|minggu|bulan|jam)\b/i;

const nameOf = (e: { id: string; name: string }) => e.name.trim() || e.id;

function listNames(lang: DocLang, names: readonly string[]): string {
  const shown = names.slice(0, MAX_LISTED).map((n) => `"${n}"`);
  const rest = names.length - shown.length;
  if (rest > 0) shown.push(phrase(lang, 'phrase.more', { count: rest }));
  return shown.join(', ');
}

/**
 * Replaces diagram ids inside an upstream message by the name of what they point to, so a lay
 * reader never sees `Task_1`. An id with no name stays.
 */
function plainMessage(graph: RichGraph, message: string): string {
  const names = new Map<string, string>();
  for (const e of graph.elements) names.set(e.id, nameOf(e));
  for (const p of graph.pools ?? []) names.set(p.id, nameOf(p));
  for (const l of graph.lanes ?? []) names.set(l.id, nameOf(l));
  let out = message;
  const ids = [...names.keys()].filter((id) => out.includes(id)).sort((a, b) => b.length - a.length);
  for (const id of ids) {
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`(?<![\\w-])${escaped}(?![\\w-])`, 'g'), `"${names.get(id)}"`);
  }
  return out;
}

function hasTiming(e: RichGraphElement): boolean {
  return e.timer !== undefined || e.eventDefinition === 'timer' || !!e.attributes?.duration?.trim();
}

/** Open questions, in this order: structure, forms, steps, timing, then what the checks report. */
export function deriveQuestions(input: QuestionInput): SourcedItem[] {
  const { graph, lang } = input;
  const out: SourcedItem[] = [];
  const seen = new Set<string>();
  const t = (key: QuestionTextKey, vars?: Record<string, string | number>) =>
    fill(QUESTION_TEXT[lang][key], vars);
  const add = (key: string, text: string, refs: string[]) => {
    let sourceKey = key;
    for (let n = 2; seen.has(sourceKey); n++) sourceKey = `${key}#${n}`;
    seen.add(sourceKey);
    out.push({ sourceKey, item: { text, refs, status: 'confirm', origin: 'derived' } });
  };
  const byId = new Map(graph.elements.map((e) => [e.id, e]));
  const sequence = graph.flows.filter(isSequenceFlow);

  for (const pool of graph.pools ?? []) {
    if (pool.blackBox) add(`blackBox:${pool.id}`, t('q.blackBox', { pool: nameOf(pool) }), [pool.id]);
  }

  const undecided = graph.elements.filter((gateway) => {
    if (!SPLIT_GATEWAYS.has(gateway.type) || gateway.attributes?.condition?.trim()) return false;
    const outgoing = sequence.filter((f) => f.from === gateway.id);
    if (!outgoing.some((f) => !f.default && !f.condition?.trim())) return false;
    // A Yes/No choice a person makes after a review needs no rule; a threshold or a wide split does.
    return QUANTITY.test(gateway.name) || (outgoing.length >= 3 && outgoing.every((f) => !f.condition?.trim()));
  });
  if (undecided.length > 0)
    add(
      'gatewayCondition',
      t('q.gatewayCondition', { gateways: listNames(lang, undecided.map(nameOf)) }),
      undecided.map((g) => g.id),
    );

  if (input.formTaskIds) {
    const withForm = new Set(input.formTaskIds);
    const missing = graph.elements.filter((e) => e.type === 'bpmn:UserTask' && !withForm.has(e.id));
    if (missing.length > 0)
      add(
        'noForm',
        t('q.noForm', { tasks: listNames(lang, missing.map(nameOf)) }),
        missing.map((e) => e.id),
      );
  }

  for (const e of graph.elements) {
    if (e.attributes?.system?.trim()) continue;
    if (e.type === 'bpmn:ServiceTask') add(`noSystem:${e.id}`, t('q.noSystem', { task: nameOf(e) }), [e.id]);
    else if (e.type === 'bpmn:SendTask')
      add(`noChannel:${e.id}`, t('q.noChannel', { task: nameOf(e) }), [e.id]);
  }

  const guarded = new Set(
    graph.elements.filter((e) => e.type === 'bpmn:BoundaryEvent' && e.attachedTo).map((e) => e.attachedTo),
  );
  const unguarded = graph.elements.filter((e) => e.type === 'bpmn:ServiceTask' && !guarded.has(e.id));
  if (unguarded.length > 0)
    add(
      'noErrorPath',
      t('q.noErrorPath', { tasks: listNames(lang, unguarded.map(nameOf)) }),
      unguarded.map((e) => e.id),
    );

  const hasTask = graph.elements.some((e) => e.type.endsWith('Task'));
  if (hasTask && !graph.elements.some(hasTiming)) add('noTimer', t('q.noTimer'), []);

  for (const i of validateGraphSemantics(graph)) {
    const ref = i.elementId ?? i.flowId ?? '';
    add(`semantic:${i.code}:${ref}`, t('q.semantic', { message: plainMessage(graph, i.message) }), ref ? [ref] : []);
  }

  for (const i of input.linkIssues ?? []) {
    add(
      `link:${i.code}:${i.elementId}`,
      i.code === 'dangling'
        ? t('q.link.dangling', { task: i.name, decision: i.decisionId ?? '' })
        : t('q.link.unlinked', { task: i.name }),
      [i.elementId],
    );
  }

  for (const i of input.formIssues ?? []) {
    const task = byId.get(i.taskId);
    add(
      `form:${i.code}:${i.taskId}:${i.fieldKey ?? ''}`,
      t('q.form', { task: task ? nameOf(task) : i.taskId, message: plainMessage(graph, i.message) }),
      [i.taskId, ...(i.fieldKey ? [i.fieldKey] : [])],
    );
  }

  for (const i of input.dmnIssues ?? []) {
    add(`dmn:${i.code}:${i.ids[0] ?? ''}`, t('q.dmn', { message: i.text }), [...i.ids]);
  }

  for (const i of input.engineIssues ?? []) {
    if (i.severity === 'info') continue;
    const el = byId.get(i.elementId);
    add(
      `engine:${i.code}:${i.elementId}`,
      t('q.engine', { element: i.params.element || (el ? nameOf(el) : i.elementId), message: i.message }),
      [i.elementId],
    );
  }

  for (const p of placeholderItems(graph)) {
    add(`placeholder:${p.id}`, t('q.placeholder', { step: p.name, kinds: p.kinds.join(', ') }), [p.id]);
  }

  return out;
}

/**
 * The non-functional checklist: one item per ISO 25010 characteristic, always "to confirm". It
 * does not depend on the diagram and never proposes a target value (decision D3).
 */
export function deriveNfr(lang: DocLang): SourcedItem[] {
  const text = QUESTION_TEXT[lang];
  return NFR_CHARACTERISTICS.map((c) => ({
    sourceKey: `nfr:${c}`,
    item: {
      text: fill(text['nfr.item'], { name: text[`nfr.${c}.name`], ask: text[`nfr.${c}.ask`] }),
      refs: [],
      status: 'confirm',
      origin: 'derived',
    },
  }));
}
