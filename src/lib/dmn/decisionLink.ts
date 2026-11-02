import type { ExecutionTarget } from '../bpmnModdle';
import type { Ext } from '../extFormat';
import {
  dropExtension,
  extensionOf,
  hasPlaceholderDecisionId,
  hasUserImplementation,
  normalizeExt,
  propOf,
  releaseImplementation,
  setExtension,
  setProp,
} from '../enginePlaceholders';
import { graphTarget } from '../graphTarget';
import type { RichGraph, RichGraphElement } from '../richGraphSchema';

/**
 * The link from a Business Rule Task to a decision, written by code on the element's `ext`; the
 * model never sees `ext`, so it can neither make nor break a link.
 *
 * - plain BPMN (`none`): the neutral attribute `studio:decisionRef` (own namespace), kept as any
 *   foreign attribute through import and export;
 * - Camunda 7: `camunda:decisionRef`, `camunda:resultVariable`, `camunda:mapDecisionResult`,
 *   `camunda:decisionRefBinding`;
 * - Camunda 8: `<zeebe:calledDecision decisionId resultVariable>`.
 *
 * Works on RichGraph only (no moddle). The decisions it is given are the compact shape of the DMN
 * projection, so a later step can pass the projection as it is.
 */

export const STUDIO_PREFIX = 'studio';
export const STUDIO_NAMESPACE = 'http://bpmn-ai-studio/schema/studio/1.0';
const NEUTRAL = `${STUDIO_PREFIX}:decisionRef`;

const C7 = {
  ref: 'camunda:decisionRef',
  binding: 'camunda:decisionRefBinding',
  mapping: 'camunda:mapDecisionResult',
  result: 'camunda:resultVariable',
} as const;
const C7_LINK_PROPS = Object.values(C7);
const C8_TYPE = 'zeebe:CalledDecision';
const BRT = 'bpmn:BusinessRuleTask';

/** What the link needs to know of a decision: the part of the DMN projection it reads. */
export interface LinkableDecision {
  id: string;
  name?: string;
  table?: {
    hitPolicy?: string;
    aggregation?: string;
    outputs: ReadonlyArray<{ name?: string; label?: string }>;
  };
  literal?: { variable?: string };
}

export type C7ResultMapping = 'singleEntry' | 'singleResult' | 'collectEntries' | 'resultList';

export interface DecisionLink {
  decisionId: string;
  /** Camunda 7 and 8 only. */
  resultVariable?: string;
  /** Camunda 7 only. */
  mapping?: string;
  /** Camunda 7 only. */
  binding?: string;
}

export interface LinkInput {
  decisionId: string;
  resultVariable?: string;
  mapping?: string;
  /** Fills the result variable and the mapping that are not given. */
  decision?: LinkableDecision;
}

export type LinkResult =
  | { ok: true; graph: RichGraph }
  | { ok: false; reason: 'not-found' | 'not-business-rule-task' | 'has-implementation' };

export interface LinkOptions {
  /** Replace an implementation of the user's own (class, job type, ...). Without it the link is refused. */
  replaceImplementation?: boolean;
}

export type LinkIssue = {
  code: 'unlinked' | 'dangling';
  elementId: string;
  name: string;
  decisionId?: string;
};

// ---- names and mapping ------------------------------------------------------------------------

const isBlank = (value: unknown): boolean => value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

function camelCase(text: string): string {
  const words = text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const joined = words.map((word, i) => (i === 0 ? word.charAt(0).toLowerCase() : word.charAt(0).toUpperCase()) + word.slice(1)).join('');
  // A variable name may not start with a digit.
  return /^\p{N}/u.test(joined) ? `_${joined}` : joined;
}

/**
 * Name for the variable that takes the result: the output's name (camelCase), else the decision id. A table with
 * several outputs returns all of them in one value, so the first output's name would mislead: it takes the
 * decision's name instead.
 */
export function defaultResultVariable(decision: LinkableDecision): string {
  if ((decision.table?.outputs.length ?? 0) > 1) return camelCase(decision.name?.trim() ?? '') || decision.id;
  const output = decision.table?.outputs[0];
  const name = camelCase(output?.name?.trim() || output?.label?.trim() || decision.literal?.variable?.trim() || '');
  return name || decision.id;
}

const SINGLE_HIT = new Set(['UNIQUE', 'FIRST', 'ANY']);
const LIST_HIT = new Set(['COLLECT', 'RULE ORDER']);

/**
 * The `camunda:mapDecisionResult` that fits what the decision returns:
 * - UNIQUE, FIRST, ANY: one output -> `singleEntry`, several -> `singleResult`;
 * - COLLECT with an aggregation (sum, min, max, count): one value -> `singleEntry`;
 * - COLLECT, RULE ORDER with one output -> `collectEntries`;
 * - anything else -> `resultList`.
 */
export function mapDecisionResult(
  hitPolicy: string | undefined,
  outputs: number | readonly unknown[],
  aggregation?: string,
): C7ResultMapping {
  const policy = (hitPolicy ?? 'UNIQUE').trim().toUpperCase();
  const count = typeof outputs === 'number' ? outputs : outputs.length;
  if (SINGLE_HIT.has(policy)) return count === 1 ? 'singleEntry' : 'singleResult';
  if (policy === 'COLLECT' && !isBlank(aggregation) && count === 1) return 'singleEntry';
  if (LIST_HIT.has(policy) && count === 1) return 'collectEntries';
  return 'resultList';
}

// The policies that return one row's outputs as one map.
const SINGLE_RESULT = new Set([...SINGLE_HIT, 'PRIORITY']);

/** What the result variable holds when the table has several outputs: one map, or a list of maps; the output names. */
export function multiOutputResult(decision: LinkableDecision | undefined): { list: boolean; outputs: string[] } | undefined {
  const table = decision?.table;
  if (!table || table.outputs.length < 2) return undefined;
  return {
    list: !SINGLE_RESULT.has((table.hitPolicy ?? 'UNIQUE').trim().toUpperCase()),
    outputs: table.outputs.map((output, i) => output.name?.trim() || output.label?.trim() || `#${i + 1}`),
  };
}

const mappingOf = (decision: LinkableDecision | undefined): C7ResultMapping | undefined =>
  decision?.table ? mapDecisionResult(decision.table.hitPolicy, decision.table.outputs, decision.table.aggregation) : undefined;

// ---- read -------------------------------------------------------------------------------------

const asString = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() !== '' ? value : undefined);

/** The link of the element, or undefined when it has none (a placeholder is not a link). */
export function readLink(element: RichGraphElement, target: ExecutionTarget): DecisionLink | undefined {
  if (element.type !== BRT) return undefined;
  const { ext } = element;
  if (target === 'none') {
    const decisionId = asString(ext?.attrs?.[NEUTRAL]);
    return decisionId ? { decisionId } : undefined;
  }
  if (target === 'c7') {
    const decisionId = asString(propOf(ext, C7.ref));
    if (!decisionId) return undefined;
    return {
      decisionId,
      resultVariable: asString(propOf(ext, C7.result)),
      mapping: asString(propOf(ext, C7.mapping)),
      binding: asString(propOf(ext, C7.binding)),
    };
  }
  const called = extensionOf(ext, C8_TYPE);
  const decisionId = asString(called?.decisionId);
  // The decision id `fillPlaceholders` wrote is a stand-in for a link, not a link.
  if (!decisionId || hasPlaceholderDecisionId(element)) return undefined;
  return { decisionId, resultVariable: asString(called?.resultVariable) };
}

// ---- write ------------------------------------------------------------------------------------

function withAttr(ext: Ext | undefined, name: string, value: string | undefined): Ext | undefined {
  const attrs = { ...ext?.attrs };
  if (value === undefined) delete attrs[name];
  else attrs[name] = value;
  return normalizeExt({ ...ext, attrs });
}

// Takes the link out of `ext` in the shape of `target`.
function clearLinkExt(ext: Ext | undefined, target: ExecutionTarget): Ext | undefined {
  if (target === 'none') return withAttr(ext, NEUTRAL, undefined);
  if (target === 'c7') return C7_LINK_PROPS.reduce<Ext | undefined>((next, name) => setProp(next, name, undefined), ext);
  return dropExtension(ext, C8_TYPE);
}

function writeLinkExt(ext: Ext | undefined, target: ExecutionTarget, link: DecisionLink): Ext | undefined {
  if (target === 'none') return withAttr(ext, NEUTRAL, link.decisionId);
  if (target === 'c7') {
    let next = setProp(ext, C7.ref, link.decisionId);
    next = setProp(next, C7.binding, link.binding ?? 'latest');
    next = setProp(next, C7.result, link.resultVariable);
    return setProp(next, C7.mapping, link.mapping);
  }
  return setExtension(ext, {
    $type: C8_TYPE,
    decisionId: link.decisionId,
    resultVariable: link.resultVariable ?? link.decisionId,
  });
}

const usesStudioAttr = (graph: RichGraph): boolean =>
  graph.elements.some((element) => Object.keys(element.ext?.attrs ?? {}).some((name) => name.startsWith(`${STUDIO_PREFIX}:`)));

// Declares the studio namespace while an element uses it, and drops the declaration when none does.
function withStudioNamespace(graph: RichGraph): RichGraph {
  const { docAttrs } = graph;
  const declared = docAttrs?.namespaces?.[STUDIO_PREFIX];
  if (usesStudioAttr(graph)) {
    if (declared === STUDIO_NAMESPACE) return graph;
    return { ...graph, docAttrs: { ...docAttrs, namespaces: { ...docAttrs?.namespaces, [STUDIO_PREFIX]: STUDIO_NAMESPACE } } };
  }
  if (declared !== STUDIO_NAMESPACE) return graph;
  const { [STUDIO_PREFIX]: _gone, ...namespaces } = docAttrs?.namespaces ?? {};
  void _gone;
  const { namespaces: _old, ...others } = docAttrs ?? {};
  void _old;
  const next = { ...others, ...(Object.keys(namespaces).length > 0 ? { namespaces } : {}) };
  const { docAttrs: _docAttrs, ...rest } = graph;
  void _docAttrs;
  return Object.keys(next).length > 0 ? { ...rest, docAttrs: next } : rest;
}

function replaceExt(graph: RichGraph, elementId: string, ext: Ext | undefined): RichGraph {
  return {
    ...graph,
    elements: graph.elements.map((element) => {
      if (element.id !== elementId) return element;
      const { ext: _old, ...rest } = element;
      void _old;
      return ext ? { ...rest, ext } : rest;
    }),
  };
}

/**
 * Links a Business Rule Task to a decision in the shape of the graph's target. Replaces a link it
 * already has. Takes out the implementation the app filled in as a placeholder; an implementation
 * of the user's own (a class, a job type) is refused unless `replaceImplementation` is set.
 */
export function linkDecision(graph: RichGraph, elementId: string, input: LinkInput, options: LinkOptions = {}): LinkResult {
  const element = graph.elements.find((candidate) => candidate.id === elementId);
  if (!element) return { ok: false, reason: 'not-found' };
  if (element.type !== BRT) return { ok: false, reason: 'not-business-rule-task' };
  const target = graphTarget(graph);
  if (hasUserImplementation(element, target) && !options.replaceImplementation) {
    return { ok: false, reason: 'has-implementation' };
  }
  const released = releaseImplementation(graph, elementId, options.replaceImplementation === true);
  const old = readLink(released.elements.find((e) => e.id === elementId) ?? element, target);
  const link: DecisionLink = {
    decisionId: input.decisionId,
    resultVariable: input.resultVariable ?? old?.resultVariable ?? (input.decision ? defaultResultVariable(input.decision) : undefined),
    mapping: input.mapping ?? mappingOf(input.decision) ?? old?.mapping,
    binding: old?.binding,
  };
  const current = released.elements.find((e) => e.id === elementId) ?? element;
  const ext = writeLinkExt(clearLinkExt(current.ext, target), target, link);
  return { ok: true, graph: withStudioNamespace(replaceExt(released, elementId, ext)) };
}

/** The graph without the link of the element. A diagram on an engine gets its placeholder back from `fillPlaceholders`. */
export function unlinkDecision(graph: RichGraph, elementId: string): RichGraph {
  const element = graph.elements.find((candidate) => candidate.id === elementId);
  if (!element || element.type !== BRT) return graph;
  const target = graphTarget(graph);
  if (!readLink(element, target)) return graph;
  return withStudioNamespace(replaceExt(graph, elementId, clearLinkExt(element.ext, target)));
}

/**
 * Moves every link of the graph from the shape of `from` to the shape of `to`. The graph's own
 * `target` is not changed (`withTarget` does that). `none` keeps only the decision id; the result
 * variable and the mapping an engine holds are lost on the way there. Going to Camunda 7 with
 * `decisions` gives each link the mapping of its decision; without them only the id moves (and,
 * for Camunda 8, the decision id doubles as the result variable it requires).
 */
export function convertLinksForTarget(
  graph: RichGraph,
  from: ExecutionTarget,
  to: ExecutionTarget,
  decisions: readonly LinkableDecision[] = [],
): RichGraph {
  if (from === to) return graph;
  let next = graph;
  for (const element of graph.elements) {
    const link = readLink(element, from);
    if (!link) continue;
    const decision = decisions.find((candidate) => candidate.id === link.decisionId);
    const moved: DecisionLink = {
      decisionId: link.decisionId,
      resultVariable: link.resultVariable ?? (decision ? defaultResultVariable(decision) : undefined),
      mapping: link.mapping ?? mappingOf(decision),
    };
    const ext = writeLinkExt(clearLinkExt(element.ext, from), to, moved);
    next = replaceExt(next, element.id, ext);
  }
  return withStudioNamespace(next);
}

// ---- checks -----------------------------------------------------------------------------------

// A reference computed at run time (`${...}`, `=...`) cannot be matched to a decision here.
const isExpression = (id: string): boolean => id.includes('${') || id.startsWith('=');

/**
 * Problems with the links of a graph, against the decisions of the same diagram:
 * - `dangling`: the link names a decision that is not there;
 * - `unlinked`: on Camunda 7 or 8, a Business Rule Task that has no link and no implementation of
 *   its own (nothing, or only the placeholder the app filled in). Plain BPMN has no such issue.
 */
export function linkIssues(graph: RichGraph, decisions: ReadonlyArray<{ id: string }>): LinkIssue[] {
  const target = graphTarget(graph);
  const known = new Set(decisions.map((decision) => decision.id));
  const issues: LinkIssue[] = [];
  for (const element of graph.elements) {
    if (element.type !== BRT) continue;
    const name = element.name.trim() || element.id;
    const link = readLink(element, target);
    if (link) {
      if (!isExpression(link.decisionId) && !known.has(link.decisionId)) {
        issues.push({ code: 'dangling', elementId: element.id, name, decisionId: link.decisionId });
      }
    } else if (target !== 'none' && !hasUserImplementation(element, target)) {
      issues.push({ code: 'unlinked', elementId: element.id, name });
    }
  }
  return issues;
}
