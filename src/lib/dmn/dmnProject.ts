import type { ExecutionTarget } from '../bpmnModdle';
import type { DmnElement } from './dmnModdle';

/**
 * Compact JSON view of a DMN definitions tree for the model: English keys, no layout, no
 * engine attributes, document order. The model never sees DI, `camunda:`/`zeebe:` data or ids it
 * did not need; BKMs, decision services and knowledge sources are listed read-only in `other`.
 */

export interface ProjectedInput {
  id: string;
  label?: string;
  expr: string;
  type?: string;
}

export interface ProjectedOutput {
  id: string;
  label?: string;
  name?: string;
  type?: string;
  /** The allowed values in rank order, as FEEL texts; PRIORITY and OUTPUT ORDER rank by them. */
  values?: string[];
}

export interface ProjectedRule {
  id: string;
  when: string[];
  then: string[];
  note?: string;
}

export interface ProjectedTable {
  hitPolicy: string;
  aggregation?: string;
  inputs: ProjectedInput[];
  outputs: ProjectedOutput[];
  rules: ProjectedRule[];
}

export interface ProjectedLiteral {
  text: string;
  type?: string;
  variable?: string;
}

export interface ProjectedDecision {
  id: string;
  name?: string;
  /** `other` is a boxed expression (context, invocation, relation, ...) or a decision without logic. */
  logic: 'table' | 'literal' | 'other';
  requires: { decisions: string[]; inputs: string[] };
  table?: ProjectedTable;
  literal?: ProjectedLiteral;
}

export interface DmnProjection {
  target: ExecutionTarget;
  decisions: ProjectedDecision[];
  inputData: { id: string; name?: string; type?: string }[];
  other: { id: string; name?: string; kind: string }[];
}

const OTHER_KINDS: Record<string, string> = {
  'dmn:BusinessKnowledgeModel': 'businessKnowledgeModel',
  'dmn:DecisionService': 'decisionService',
  'dmn:KnowledgeSource': 'knowledgeSource',
};

const list = (element: DmnElement, key: string) => (element[key] as DmnElement[] | undefined) ?? [];
const text = (element: DmnElement | undefined) => ((element?.text as string | undefined) ?? '').trim();

// Keys with no value are left out, so the JSON stays short and its key order is fixed by this code.
function compact<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined && entry !== '')) as T;
}

/** Splits a unary-tests text on the commas outside strings and brackets: `"a","b, c"` is two values. */
export function splitValues(source: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quoted = false;
  let start = 0;
  for (let at = 0; at < source.length; at++) {
    const char = source[at];
    if (quoted) {
      if (char === '\\') at++;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === '(' || char === '[') depth++;
    else if (char === ')' || char === ']') depth = Math.max(0, depth - 1);
    else if (char === ',' && depth === 0) {
      parts.push(source.slice(start, at));
      start = at + 1;
    }
  }
  parts.push(source.slice(start));
  return parts.map((part) => part.trim()).filter((part) => part !== '');
}

const refId = (ref: DmnElement | undefined) => (ref?.href as string | undefined)?.replace(/^#/, '');

function outputValues(output: DmnElement): string[] | undefined {
  const values = splitValues(text(output.outputValues as DmnElement | undefined));
  return values.length > 0 ? values : undefined;
}

function projectTable(table: DmnElement): ProjectedTable {
  return {
    hitPolicy: (table.hitPolicy as string | undefined) ?? 'UNIQUE',
    ...(table.aggregation ? { aggregation: table.aggregation as string } : {}),
    inputs: list(table, 'input').map((input) => {
      const expression = input.inputExpression as DmnElement | undefined;
      const type = expression?.typeRef as string | undefined;
      return {
        id: input.id as string,
        ...(input.label ? { label: input.label as string } : {}),
        expr: text(expression),
        ...(type ? { type } : {}),
      };
    }),
    outputs: list(table, 'output').map((output) =>
      compact({
        id: output.id as string,
        label: output.label as string | undefined,
        name: output.name as string | undefined,
        type: output.typeRef as string | undefined,
        values: outputValues(output),
      }),
    ),
    rules: list(table, 'rule').map((rule) =>
      compact({
        id: rule.id as string,
        when: list(rule, 'inputEntry').map(text),
        then: list(rule, 'outputEntry').map(text),
        note: (rule.description as string | undefined)?.trim() || undefined,
      }),
    ),
  };
}

function projectDecision(decision: DmnElement): ProjectedDecision {
  const requires = { decisions: [] as string[], inputs: [] as string[] };
  for (const requirement of list(decision, 'informationRequirement')) {
    const decisionId = refId(requirement.requiredDecision as DmnElement | undefined);
    const inputId = refId(requirement.requiredInput as DmnElement | undefined);
    if (decisionId && !requires.decisions.includes(decisionId)) requires.decisions.push(decisionId);
    if (inputId && !requires.inputs.includes(inputId)) requires.inputs.push(inputId);
  }
  const logic = decision.decisionLogic as DmnElement | undefined;
  const base = { id: decision.id as string, name: decision.name as string | undefined };
  if (logic?.$type === 'dmn:DecisionTable') {
    return compact({ ...base, logic: 'table' as const, requires, table: projectTable(logic) });
  }
  if (logic?.$type === 'dmn:LiteralExpression') {
    const variable = (decision.variable as DmnElement | undefined)?.name as string | undefined;
    return compact({
      ...base,
      logic: 'literal' as const,
      requires,
      literal: compact({ text: text(logic), type: logic.typeRef as string | undefined, variable }),
    });
  }
  return compact({ ...base, logic: 'other' as const, requires });
}

/** Projection of `definitions`; `target` is the document's target and is copied as is. */
export function projectDmn(definitions: DmnElement, target: ExecutionTarget): DmnProjection {
  const projection: DmnProjection = { target, decisions: [], inputData: [], other: [] };
  for (const element of list(definitions, 'drgElement')) {
    if (element.$type === 'dmn:Decision') projection.decisions.push(projectDecision(element));
    else if (element.$type === 'dmn:InputData') {
      projection.inputData.push(
        compact({
          id: element.id as string,
          name: element.name as string | undefined,
          type: (element.variable as DmnElement | undefined)?.typeRef as string | undefined,
        }),
      );
    } else {
      projection.other.push(
        compact({ id: element.id as string, name: element.name as string | undefined, kind: OTHER_KINDS[element.$type] ?? element.$type }),
      );
    }
  }
  return projection;
}

/** The projection as the one-line JSON the model reads; the same tree always gives the same bytes. */
export function projectDmnJson(definitions: DmnElement, target: ExecutionTarget): string {
  return JSON.stringify(projectDmn(definitions, target));
}
