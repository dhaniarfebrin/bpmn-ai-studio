import type { DmnSelected } from './dmnStore';

/**
 * What the user picked in dmn-js, as the Assistant shows and sends it. Works on dmn-js's own moddle objects
 * (the editor already holds them), so nothing here loads dmn-moddle. The id that matters is the one the ops and the
 * `[SELECTION]` block point at: a decision, an input data node, a rule row, an input or an output column.
 */

/** The slice of a moddle element this reads. */
export interface Node {
  $type?: string;
  $parent?: Node;
  id?: string;
  name?: string;
  label?: string;
  text?: string;
  [key: string]: unknown;
}

const list = (node: Node | undefined, key: string): Node[] => (Array.isArray(node?.[key]) ? (node?.[key] as Node[]) : []);
const textOf = (node: Node | undefined) => (typeof node?.text === 'string' ? node.text.trim() : '');
const str = (value: unknown) => (typeof value === 'string' ? value : '');

/**
 * The id a selected dmn-js element stands for. A table cell is its rule row; the expression of an input is that
 * input column; the name of a decision (or its literal expression) is the decision. Anything else (a knowledge
 * source, a connection, a cell outside a rule) is not an item.
 */
export function pickedId(bo: Node | undefined): string | null {
  if (!bo?.$type) return null;
  switch (bo.$type) {
    case 'dmn:Decision':
    case 'dmn:InputData':
    case 'dmn:DecisionRule':
    case 'dmn:InputClause':
    case 'dmn:OutputClause':
      return bo.id ?? null;
    case 'dmn:DecisionTable':
      return bo.$parent?.$type === 'dmn:Decision' ? (bo.$parent.id ?? null) : null;
    default: {
      const parent = bo.$parent;
      if (!parent?.$type) return null;
      if (parent.$type === 'dmn:DecisionRule' || parent.$type === 'dmn:InputClause') return parent.id ?? null;
      if (parent.$type === 'dmn:Decision') return parent.id ?? null;
      return null;
    }
  }
}

/** The items for `ids` in the document, in the order of `ids`. An id the document does not have is dropped. */
export function selectedItems(definitions: object | undefined, ids: readonly string[]): DmnSelected[] {
  const drg = (definitions as { drgElement?: unknown } | undefined)?.drgElement;
  const elements = (Array.isArray(drg) ? drg : []) as Node[];
  const found = new Map<string, DmnSelected>();
  for (const element of elements) {
    if (element.id && (element.$type === 'dmn:Decision' || element.$type === 'dmn:InputData')) {
      found.set(element.id, {
        id: element.id,
        kind: element.$type === 'dmn:Decision' ? 'decision' : 'inputData',
        name: str(element.name),
      });
    }
    const table = element.decisionLogic as Node | undefined;
    if (element.$type !== 'dmn:Decision' || table?.$type !== 'dmn:DecisionTable') continue;
    const decisionName = str(element.name);
    list(table, 'rule').forEach((rule, index) => {
      if (rule.id) found.set(rule.id, { id: rule.id, kind: 'rule', name: '', decisionName, row: index + 1 });
    });
    for (const input of list(table, 'input')) {
      if (!input.id) continue;
      const name = str(input.label) || textOf(input.inputExpression as Node | undefined);
      found.set(input.id, { id: input.id, kind: 'input', name, decisionName });
    }
    for (const output of list(table, 'output')) {
      if (!output.id) continue;
      found.set(output.id, { id: output.id, kind: 'output', name: str(output.label) || str(output.name), decisionName });
    }
  }
  return ids.flatMap((id) => {
    const item = found.get(id);
    return item ? [item] : [];
  });
}
