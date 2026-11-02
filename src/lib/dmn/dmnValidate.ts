import { lintExpression } from '@bpmn-io/feel-lint';
import type { ExecutionTarget } from '../bpmnModdle';
import { type DmnElement, parseDmn } from './dmnModdle';

/**
 * Checks on a DMN definitions tree. Errors are structural (ids, entry counts, references) and FEEL
 * syntax. Engine rules for the target are warnings only, including a missing C7 history time to
 * live (the export adds it). Nothing here blocks an export; callers decide what to show.
 */

export type DmnIssueSeverity = 'error' | 'warning';

export interface DmnIssue {
  severity: DmnIssueSeverity;
  code: string;
  /** Elements the issue is about, most specific first. */
  ids: string[];
  /** English, for the model, the CLI and the tests. */
  text: string;
  /** The values `text` is built from, so the screen can write the same sentence in its own language (key `dmn.v.<code>`). */
  params?: Record<string, string | number>;
}

// Pure XML NCName (letters, digits, `.`, `-`, `_`; no colon, no leading digit/dot/dash).
const NCNAME = /^[\p{L}_][\p{L}\p{N}._\-·]*$/u;
const FEEL_LANGUAGE = /feel/i;
const C7_UNSUPPORTED_HIT_POLICIES = new Set(['PRIORITY', 'OUTPUT ORDER']);
// These two rank the matches by the output values; the engines that run them have no other ranking.
const RANKED_HIT_POLICIES = C7_UNSUPPORTED_HIT_POLICIES;

const list = (element: DmnElement, key: string) => (element[key] as DmnElement[] | undefined) ?? [];
const one = (element: DmnElement, key: string) => element[key] as DmnElement | undefined;
const textOf = (element: DmnElement | undefined) => ((element?.text as string | undefined) ?? '').trim();
const isFeel = (language: unknown) => typeof language !== 'string' || language === '' || FEEL_LANGUAGE.test(language);
const label = (element: DmnElement) => element.name || element.id || element.$type;

// Every moddle element below `root`, document order (child keys follow the descriptor order).
function* walk(root: DmnElement): Generator<DmnElement> {
  yield root;
  for (const [key, value] of Object.entries(root)) {
    if (key.startsWith('$')) continue;
    for (const child of Array.isArray(value) ? value : [value]) {
      if (child && typeof child === 'object' && typeof (child as DmnElement).$type === 'string') yield* walk(child as DmnElement);
    }
  }
}

const bkmBody = (bkm: DmnElement) => {
  const logic = one(bkm, 'encapsulatedLogic');
  return logic && one(logic, 'body');
};

const isDecisionTable = (element: DmnElement) => element.$type === 'dmn:DecisionTable';
const isLiteral = (element: DmnElement) => element.$type === 'dmn:LiteralExpression';

function structureIssues(definitions: DmnElement, elements: DmnElement[], issues: DmnIssue[]): void {
  const seen = new Map<string, number>();
  for (const element of elements) {
    if (typeof element.id !== 'string' || element.id === '') continue;
    seen.set(element.id, (seen.get(element.id) ?? 0) + 1);
    if (!NCNAME.test(element.id)) {
      issues.push({ severity: 'error', code: 'invalid-id', ids: [element.id], text: `Id "${element.id}" is not a valid XML name (letters, digits, "." "-" "_"; no spaces, no leading digit).`, params: { id: element.id } });
    }
  }
  for (const [id, count] of seen) {
    if (count > 1) issues.push({ severity: 'error', code: 'duplicate-id', ids: [id], text: `Id "${id}" is used ${count} times.`, params: { id, n: count } });
  }

  const known = new Set(seen.keys());
  for (const element of elements) {
    if (element.$type !== 'dmn:DMNElementReference') continue;
    const href = element.href as string | undefined;
    if (!href?.startsWith('#') || known.has(href.slice(1))) continue;
    const owner = element.$parent as DmnElement | undefined;
    const decision = owner?.$parent as DmnElement | undefined;
    issues.push({
      severity: 'error',
      code: 'dangling-reference',
      ids: [decision?.id ?? owner?.id ?? definitions.id ?? '', href.slice(1)].filter(Boolean),
      text: `${decision ? `"${label(decision)}"` : 'A requirement'} points to "${href.slice(1)}", which is not in this file.`,
      ...(decision ? { params: { name: label(decision), href: href.slice(1) } } : {}),
    });
  }

  for (const table of elements.filter(isDecisionTable)) {
    const inputs = list(table, 'input').length;
    const outputs = list(table, 'output').length;
    const decision = table.$parent as DmnElement | undefined;
    const name = decision ? `"${label(decision)}"` : `Table ${table.id ?? ''}`;
    if (outputs === 0) {
      issues.push({ severity: 'error', code: 'table-no-output', ids: [table.id ?? '', decision?.id ?? ''].filter(Boolean), text: `${name} has no output column.`, ...(decision ? { params: { name: label(decision) } } : {}) });
    }
    for (const rule of list(table, 'rule')) {
      const inputEntries = list(rule, 'inputEntry').length;
      const outputEntries = list(rule, 'outputEntry').length;
      if (inputEntries !== inputs || outputEntries !== outputs) {
        issues.push({
          severity: 'error',
          code: 'entry-count',
          ids: [rule.id ?? '', table.id ?? ''].filter(Boolean),
          text: `${name}, rule ${rule.id ?? ''}: ${inputEntries} input and ${outputEntries} output cells, but the table has ${inputs} input and ${outputs} output columns.`,
          ...(decision ? { params: { name: label(decision), rule: rule.id ?? '', inputEntries, outputEntries, inputs, outputs } } : {}),
        });
      }
    }
  }
}

type FeelContext = { variables: { name: string }[]; language: unknown };

// Where a FEEL cell sits: the English words of the text, and the parts the screen words in its own language.
type Where = { place: 'literal' | 'input' | 'inputCell' | 'outputCell' | 'body'; subject: string; label?: string; rule?: string };

const whereText = ({ place, subject, label, rule }: Where): string =>
  ({
    literal: `"${subject}" literal expression`,
    input: `"${subject}" input "${label}"`,
    inputCell: `"${subject}" rule ${rule} input cell`,
    outputCell: `"${subject}" rule ${rule} output cell`,
    body: `"${subject}" body`,
  })[place];

function lintCell(
  element: DmnElement | undefined,
  dialect: 'expression' | 'unaryTests',
  context: FeelContext,
  where: Where,
  issues: DmnIssue[],
): void {
  const text = textOf(element);
  if (!element || text === '' || !isFeel(element.expressionLanguage ?? context.language)) return;
  // A unary-test cell may be just "-" (any value).
  if (dialect === 'unaryTests' && text === '-') return;
  for (const message of lintExpression(text, { dialect, variables: context.variables })) {
    const isError = message.severity === 'error';
    issues.push({
      severity: isError ? 'error' : 'warning',
      code: isError ? 'feel-syntax' : 'feel-lint',
      ids: [element.id ?? ''].filter(Boolean),
      text: `${whereText(where)}: ${message.message ?? 'FEEL problem'} in "${text}"${message.from === undefined ? '' : ` (position ${message.from})`}.`,
      params: {
        place: where.place,
        subject: where.subject,
        label: where.label ?? '',
        rule: where.rule ?? '',
        message: message.message ?? 'FEEL problem',
        cell: text,
        at: message.from === undefined ? '' : String(message.from),
      },
    });
  }
}

function feelIssues(definitions: DmnElement, elements: DmnElement[], issues: DmnIssue[]): void {
  const variables = elements
    .filter((element) => ['dmn:InputData', 'dmn:Decision', 'dmn:BusinessKnowledgeModel'].includes(element.$type) && element.name)
    .map((element) => ({ name: element.name as string }));

  const context: FeelContext = { variables, language: definitions.expressionLanguage };
  for (const decision of elements.filter((element) => element.$type === 'dmn:Decision')) {
    const subject = label(decision);
    const logic = one(decision, 'decisionLogic');
    if (!logic) continue;
    if (isLiteral(logic)) lintCell(logic, 'expression', context, { place: 'literal', subject }, issues);
    if (!isDecisionTable(logic)) continue;
    for (const input of list(logic, 'input')) lintCell(one(input, 'inputExpression'), 'expression', context, { place: 'input', subject, label: label(input) }, issues);
    for (const rule of list(logic, 'rule')) {
      for (const entry of list(rule, 'inputEntry')) lintCell(entry, 'unaryTests', context, { place: 'inputCell', subject, rule: rule.id ?? '' }, issues);
      for (const entry of list(rule, 'outputEntry')) lintCell(entry, 'expression', context, { place: 'outputCell', subject, rule: rule.id ?? '' }, issues);
    }
  }

  for (const bkm of elements.filter((element) => element.$type === 'dmn:BusinessKnowledgeModel')) {
    const body = bkmBody(bkm);
    if (!body || !isLiteral(body)) continue;
    const parameters = list(one(bkm, 'encapsulatedLogic')!, 'formalParameter')
      .filter((parameter) => parameter.name)
      .map((parameter) => ({ name: parameter.name as string }));
    lintCell(body, 'expression', { ...context, variables: [...variables, ...parameters] }, { place: 'body', subject: label(bkm) }, issues);
  }
}

function engineIssues(target: ExecutionTarget, definitions: DmnElement, elements: DmnElement[], issues: DmnIssue[]): void {
  if (target === 'none') return;
  const decisions = elements.filter((element) => element.$type === 'dmn:Decision');

  if (target === 'c7') {
    for (const decision of decisions) {
      if (!decision.get('camunda:historyTimeToLive')) {
        issues.push({
          severity: 'warning',
          code: 'c7-history-ttl-missing',
          ids: [decision.id ?? ''].filter(Boolean),
          text: `"${label(decision)}" has no history time to live; Camunda 7 refuses to deploy it. Export adds camunda:historyTimeToLive="180".`,
          params: { name: label(decision) },
        });
      }
    }
    for (const element of elements) {
      if (element.$type === 'dmn:BusinessKnowledgeModel') {
        issues.push({ severity: 'warning', code: 'c7-bkm-not-executable', ids: [element.id ?? ''].filter(Boolean), text: `"${label(element)}" is a business knowledge model; Camunda 7 does not execute it.`, params: { name: label(element) } });
      } else if (element.$type === 'dmn:DecisionService') {
        issues.push({ severity: 'warning', code: 'c7-decision-service-not-executable', ids: [element.id ?? ''].filter(Boolean), text: `"${label(element)}" is a decision service; Camunda 7 does not execute it.`, params: { name: label(element) } });
      } else if (isDecisionTable(element) && C7_UNSUPPORTED_HIT_POLICIES.has(element.hitPolicy as string)) {
        const decision = element.$parent as DmnElement | undefined;
        issues.push({
          severity: 'warning',
          code: 'c7-hit-policy-unsupported',
          ids: [element.id ?? '', decision?.id ?? ''].filter(Boolean),
          text: `"${decision ? label(decision) : (element.id ?? 'Table')}" uses hit policy ${element.hitPolicy as string}, which Camunda 7 rejects.`,
          params: { name: decision ? label(decision) : (element.id ?? 'Table'), policy: element.hitPolicy as string },
        });
      }
    }
    return;
  }

  // c8: FEEL is the only expression language, and a BKM body must be a literal expression.
  for (const element of elements) {
    if (element.expressionLanguage !== undefined && !isFeel(element.expressionLanguage)) {
      issues.push({
        severity: 'warning',
        code: 'c8-feel-only',
        ids: [element.id ?? definitions.id ?? ''].filter(Boolean),
        text: `Expression language "${element.expressionLanguage as string}" on ${element.id ?? element.$type}; Camunda 8 runs FEEL only.`,
        params: { language: element.expressionLanguage as string, on: element.id ?? element.$type },
      });
    }
    if (element.$type === 'dmn:BusinessKnowledgeModel') {
      const body = bkmBody(element);
      if (body && !isLiteral(body)) {
        issues.push({ severity: 'warning', code: 'c8-bkm-literal-only', ids: [element.id ?? ''].filter(Boolean), text: `"${label(element)}" has a ${body.$type.replace('dmn:', '')} body; Camunda 8 runs a literal expression in a business knowledge model only.`, params: { name: label(element), body: body.$type.replace('dmn:', '') } });
      }
    }
  }
}

// C7 rejects these policies outright (`c7-hit-policy-unsupported`), so it gets no second warning.
function rankingIssues(target: ExecutionTarget, elements: DmnElement[], issues: DmnIssue[]): void {
  if (target === 'c7') return;
  for (const table of elements.filter(isDecisionTable)) {
    if (!RANKED_HIT_POLICIES.has(table.hitPolicy as string)) continue;
    if (list(table, 'output').some((output) => textOf(one(output, 'outputValues')) !== '')) continue;
    const decision = table.$parent as DmnElement | undefined;
    const name = decision ? label(decision) : (table.id ?? 'Table');
    issues.push({
      severity: 'warning',
      code: 'hit-policy-no-output-values',
      ids: [table.id ?? '', decision?.id ?? ''].filter(Boolean),
      text: `"${name}" uses hit policy ${table.hitPolicy as string}, but no output lists its values in rank order, so the engine returns the rows in table order. Give the output its values, highest priority first.`,
      params: { name, policy: table.hitPolicy as string },
    });
  }
}

/** Issues of a parsed definitions tree for `target`, in a stable order: structure, FEEL, engine. */
export function validateDmn(definitions: DmnElement, target: ExecutionTarget): DmnIssue[] {
  const elements = [...walk(definitions)];
  const issues: DmnIssue[] = [];
  structureIssues(definitions, elements, issues);
  feelIssues(definitions, elements, issues);
  engineIssues(target, definitions, elements, issues);
  rankingIssues(target, elements, issues);
  return issues;
}

// Drops the line/column rows moddle puts between the message and the nested error.
const readable = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !/^(line|column):/.test(line))
    .join('; ');

// Moddle warnings arrive as JSON text ({ message, element, ... }); the message is the readable part.
function warningMessage(warning: string): string {
  try {
    const message = (JSON.parse(warning) as { message?: unknown }).message;
    if (typeof message === 'string') return readable(message);
  } catch {
    // Plain text.
  }
  return readable(warning);
}

/**
 * Parses `xml` with the target's moddle and validates it. A file that cannot be parsed gives one
 * `parse-error`; moddle warnings (unknown elements and the like) are `moddle-warning` errors.
 */
export async function validateDmnXml(xml: string, target: ExecutionTarget): Promise<DmnIssue[]> {
  let parsed;
  try {
    parsed = await parseDmn(xml, target);
  } catch (error) {
    const text = error instanceof Error ? error.message.split('\n')[0] : String(error);
    return [{ severity: 'error', code: 'parse-error', ids: [], text }];
  }
  const warnings: DmnIssue[] = parsed.warnings.map((warning) => ({ severity: 'error', code: 'moddle-warning', ids: [], text: warningMessage(warning) }));
  return [...warnings, ...validateDmn(parsed.definitions, target)];
}
