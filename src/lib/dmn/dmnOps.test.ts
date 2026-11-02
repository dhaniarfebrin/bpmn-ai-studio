// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { DMN_OP_LIMITS, isMutatingOp, parseDmnOps } from './dmnOps';

const table = { inputs: [{ expr: 'age', type: 'number' }], outputs: [{ name: 'risk', type: 'string' }], rules: [{ when: ['< 18'], then: ['"high"'] }] };

describe('parseDmnOps', () => {
  it('accepts every op of the vocabulary', () => {
    const parsed = parseDmnOps([
      { op: 'addDecision', key: 'risk', name: 'Risk', table, requires: { inputs: ['age'] } },
      { op: 'addDecision', name: 'Label', literal: { text: '"x"' } },
      { op: 'renameDecision', id: 'risk', name: 'Risk level' },
      { op: 'removeDecision', id: 'risk' },
      { op: 'setHitPolicy', decisionId: 'risk', hitPolicy: 'COLLECT', aggregation: 'SUM' },
      { op: 'addInput', decisionId: 'risk', expr: 'income' },
      { op: 'updateInput', id: 'Input_1', label: 'Income' },
      { op: 'removeInput', id: 'Input_1' },
      { op: 'addOutput', decisionId: 'risk', name: 'score' },
      { op: 'updateOutput', id: 'Output_1', type: 'number' },
      { op: 'removeOutput', id: 'Output_1' },
      { op: 'addRule', decisionId: 'risk', at: 0, when: ['-'], then: ['"x"'], note: 'n' },
      { op: 'updateRule', id: 'Rule_1', cells: [{ column: 'Input_1', text: '> 3' }] },
      { op: 'removeRule', id: 'Rule_1' },
      { op: 'moveRule', id: 'Rule_1', to: 0 },
      { op: 'setLiteral', decisionId: 'label', text: '1' },
      { op: 'addInputData', key: 'age', name: 'Age', type: 'number' },
      { op: 'removeInputData', id: 'age' },
      { op: 'addRequirement', decisionId: 'risk', requiredId: 'age' },
      { op: 'removeRequirement', decisionId: 'risk', requiredId: 'age' },
      { op: 'clarify', question: 'Which?', options: ['a', 'b'] },
      { op: 'unsupported', reason: 'no' },
    ]);
    expect(parsed.ok && parsed.ops).toHaveLength(22);
  });

  it('reads a hit policy the way a model writes it', () => {
    const parsed = parseDmnOps([
      { op: 'setHitPolicy', decisionId: 'd', hitPolicy: 'rule_order' },
      { op: 'setHitPolicy', decisionId: 'd', hitPolicy: 'collect', aggregation: 'sum' },
    ]);
    expect(parsed.ok && parsed.ops).toMatchObject([{ hitPolicy: 'RULE ORDER' }, { hitPolicy: 'COLLECT', aggregation: 'SUM' }]);
  });

  it.each([
    ['unknown op', [{ op: 'dropEverything' }]],
    ['both table and literal', [{ op: 'addDecision', name: 'x', table, literal: { text: '1' } }]],
    ['neither table nor literal', [{ op: 'addDecision', name: 'x' }]],
    ['table without an output', [{ op: 'addDecision', name: 'x', table: { ...table, outputs: [] } }]],
    ['empty name', [{ op: 'renameDecision', id: 'a', name: ' ' }]],
    ['bad hit policy', [{ op: 'setHitPolicy', decisionId: 'a', hitPolicy: 'MANY' }]],
    ['updateRule with nothing to change', [{ op: 'updateRule', id: 'Rule_1' }]],
    ['negative index', [{ op: 'moveRule', id: 'Rule_1', to: -1 }]],
    ['too many ops', Array.from({ length: DMN_OP_LIMITS.ops + 1 }, () => ({ op: 'removeRule', id: 'r' }))],
    ['not an array', { op: 'removeRule', id: 'r' }],
  ])('rejects %s with a short error', (_label, value) => {
    const parsed = parseDmnOps(value);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error.split('\n').length).toBeLessThanOrEqual(5);
  });

  it('tells replies from changes', () => {
    const parsed = parseDmnOps([{ op: 'clarify', question: 'q' }, { op: 'removeRule', id: 'r' }]);
    expect(parsed.ok && parsed.ops.map(isMutatingOp)).toEqual([false, true]);
  });

  it('accepts "values" on an output spec, addOutput and updateOutput and caps their number', () => {
    const output = { name: 'risk', type: 'string', values: ['"high"', '"low"'] };
    const parsed = parseDmnOps([
      { op: 'addDecision', name: 'x', table: { ...table, outputs: [output] } },
      { op: 'addOutput', decisionId: 'x', ...output },
      { op: 'updateOutput', id: 'Output_1', values: [] },
    ]);
    expect(parsed.ok && parsed.ops).toHaveLength(3);
    const many = Array.from({ length: DMN_OP_LIMITS.values + 1 }, (_, i) => `"v${i}"`);
    expect(parseDmnOps([{ op: 'updateOutput', id: 'Output_1', values: many }]).ok).toBe(false);
    expect(parseDmnOps([{ op: 'updateOutput', id: 'Output_1', values: [1] }]).ok).toBe(false);
  });
});
