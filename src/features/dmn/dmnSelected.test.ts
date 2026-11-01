import { describe, expect, it } from 'vitest';
import { dmnChipLabel, dmnChips } from './dmnChips';
import { type Node, pickedId, selectedItems } from './dmnSelected';

// The moddle objects dmn-js hands out, as plain nodes with `$parent` links.
function tree() {
  const defs: Node = { $type: 'dmn:Definitions' };
  const risk: Node = { $type: 'dmn:Decision', id: 'risk', name: 'Risk level', $parent: defs };
  const table: Node = { $type: 'dmn:DecisionTable', id: 'table', $parent: risk };
  const input: Node = { $type: 'dmn:InputClause', id: 'in1', $parent: table };
  const expression: Node = { $type: 'dmn:LiteralExpression', text: 'score', $parent: input };
  input.inputExpression = expression;
  const labelled: Node = { $type: 'dmn:InputClause', id: 'in2', label: 'Amount', $parent: table };
  labelled.inputExpression = { $type: 'dmn:LiteralExpression', text: 'amount', $parent: labelled };
  const output: Node = { $type: 'dmn:OutputClause', id: 'out1', name: 'level', $parent: table };
  const rule1: Node = { $type: 'dmn:DecisionRule', id: 'r1', $parent: table };
  const rule2: Node = { $type: 'dmn:DecisionRule', id: 'r2', $parent: table };
  const entry: Node = { $type: 'dmn:UnaryTests', id: 'e1', text: '< 600', $parent: rule2 };
  const result: Node = { $type: 'dmn:LiteralExpression', id: 'e2', text: '"x"', $parent: rule2 };
  Object.assign(table, { input: [input, labelled], output: [output], rule: [rule1, rule2] });
  Object.assign(risk, { decisionLogic: table });
  const data: Node = { $type: 'dmn:InputData', id: 'age', name: 'Age', $parent: defs };
  Object.assign(defs, { drgElement: [data, risk] });
  return { defs, risk, table, input, expression, output, rule2, entry, result, data };
}

describe('pickedId', () => {
  it('maps a decision, an input data node, a row, and both kinds of column to their own id', () => {
    const t = tree();
    expect(pickedId(t.risk)).toBe('risk');
    expect(pickedId(t.data)).toBe('age');
    expect(pickedId(t.rule2)).toBe('r2');
    expect(pickedId(t.input)).toBe('in1');
    expect(pickedId(t.output)).toBe('out1');
  });

  it('maps a table cell to its row, an input expression to its column, and the table to its decision', () => {
    const t = tree();
    expect(pickedId(t.entry)).toBe('r2');
    expect(pickedId(t.result)).toBe('r2');
    expect(pickedId(t.expression)).toBe('in1');
    expect(pickedId(t.table)).toBe('risk');
  });

  it('is null for what is not an item', () => {
    expect(pickedId(undefined)).toBeNull();
    expect(pickedId({ $type: 'dmn:KnowledgeSource', id: 'ks' })).toBeNull();
    expect(pickedId({ $type: 'dmn:Definitions' })).toBeNull();
    expect(pickedId({ $type: 'dmn:LiteralExpression', text: 'x' })).toBeNull();
  });
});

describe('selectedItems', () => {
  it('reads kind, name, owner and row position from the document, in the order asked', () => {
    const { defs } = tree();
    expect(selectedItems(defs, ['r2', 'risk', 'in1', 'in2', 'out1', 'age'])).toEqual([
      { id: 'r2', kind: 'rule', name: '', decisionName: 'Risk level', row: 2 },
      { id: 'risk', kind: 'decision', name: 'Risk level' },
      { id: 'in1', kind: 'input', name: 'score', decisionName: 'Risk level' },
      { id: 'in2', kind: 'input', name: 'Amount', decisionName: 'Risk level' },
      { id: 'out1', kind: 'output', name: 'level', decisionName: 'Risk level' },
      { id: 'age', kind: 'inputData', name: 'Age' },
    ]);
  });

  it('drops an id the document does not have (a deleted row)', () => {
    const { defs } = tree();
    expect(selectedItems(defs, ['gone', 'r1']).map((item) => item.id)).toEqual(['r1']);
    expect(selectedItems(undefined, ['r1'])).toEqual([]);
  });
});

describe('chip labels', () => {
  it('names a decision by its name, a row by position and decision, a column by its name and decision', () => {
    const { defs } = tree();
    const chips = dmnChips(selectedItems(defs, ['risk', 'r2', 'in2', 'age']));
    expect(chips).toEqual([
      { id: 'risk', label: 'Risk level' },
      { id: 'r2', label: 'Row 2 · Risk level' },
      { id: 'in2', label: 'Input Amount · Risk level' },
      { id: 'age', label: 'Age' },
    ]);
  });

  it('falls back to what the item is when it has no name', () => {
    expect(dmnChipLabel({ id: 'd', kind: 'decision', name: '' })).toBe('Decision');
    expect(dmnChipLabel({ id: 'o', kind: 'output', name: '', decisionName: '' })).toBe('Output unnamed · unnamed');
  });
});
