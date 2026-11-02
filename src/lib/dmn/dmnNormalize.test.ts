// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { applyDmnOps } from './dmnApply';
import type { DmnElement } from './dmnModdle';
import { normalizeDmnOps } from './dmnNormalize';
import type { DmnOp } from './dmnOps';
import { projectDmn } from './dmnProject';
import { counterIds, loadFixture, ops } from './testUtils';

const full = () => loadFixture('dmn/full.dmn');
type Op<N extends DmnOp['op']> = Extract<DmnOp, { op: N }>;

async function normalize(raw: Record<string, unknown>[], definitions?: DmnElement) {
  return normalizeDmnOps(ops(...raw), definitions ?? (await full()));
}

describe('normalizeDmnOps', () => {
  it('returns the same op objects and no diagnostics when nothing needs repair', async () => {
    const input = ops(
      { op: 'addRule', decisionId: 'Decision_risk', when: ['> 5', '-'], then: ['"x"'] },
      { op: 'renameDecision', id: 'Decision_risk', name: 'R' },
      { op: 'removeRule', id: 'Rule_1' },
    );
    const result = normalizeDmnOps(input, await full());
    expect(result.diagnostics).toEqual([]);
    result.ops.forEach((op, index) => expect(op).toBe(input[index]));
  });

  it('turns an empty input cell into "-" and leaves an empty output cell alone', async () => {
    const { ops: out, diagnostics } = await normalize([{ op: 'addRule', decisionId: 'Decision_risk', when: ['', '  '], then: [''] }]);
    expect(out[0]).toMatchObject({ when: ['-', '-'], then: [''] });
    expect(diagnostics.map((d) => d.code)).toEqual(['dash', 'dash']);
  });

  it('strips a leading "=" from cells and literal text but keeps ">=" and "=="', async () => {
    const { ops: out, diagnostics } = await normalize([
      { op: 'addRule', decisionId: 'Decision_risk', when: ['= 5', '>= 3'], then: ['= "x"'] },
      { op: 'setLiteral', decisionId: 'Decision_label', text: '= if a then 1 else 2' },
      { op: 'setLiteral', decisionId: 'Decision_label', text: '== 1' },
    ]);
    expect(out[0]).toMatchObject({ when: ['5', '>= 3'], then: ['"x"'] });
    expect(out[1]).toMatchObject({ text: 'if a then 1 else 2' });
    expect(out[2]).toMatchObject({ text: '== 1' });
    expect(diagnostics.map((d) => [d.code, d.opIndex])).toEqual([['stripEq', 0], ['stripEq', 0], ['stripEq', 1]]);
    expect(diagnostics[0].text).toBe('= 5');
  });

  it('quotes a bare word in a string output column, not in a number column', async () => {
    const { ops: out, diagnostics } = await normalize([
      { op: 'addRule', decisionId: 'Decision_risk', when: ['high', '5'], then: ['medium risk'] },
    ]);
    // Both input columns are number-typed in the fixture, so only the output is quoted.
    expect(out[0]).toMatchObject({ when: ['high', '5'], then: ['"medium risk"'] });
    expect(diagnostics.map((d) => d.code)).toEqual(['quoted']);
  });

  it('quotes each word of a list in a string input column', async () => {
    const { ops: out } = await normalize([
      { op: 'addDecision', key: 'tier', name: 'Tier', table: { inputs: [{ expr: 'segment', type: 'string' }], outputs: [{ name: 'tier', type: 'string' }], rules: [{ when: ['gold, silver'], then: ['top'] }, { when: ['not("a")'], then: ['"b"'] }] } },
    ]);
    expect(out[0]).toMatchObject({ table: { rules: [{ when: ['"gold", "silver"'], then: ['"top"'] }, { when: ['not("a")'], then: ['"b"'] }] } });
  });

  it.each([
    ['true', 'a FEEL literal'],
    ['null', 'a FEEL literal'],
    ['"already"', 'already quoted'],
    ['-', 'the any marker'],
    ['< 5', 'a comparison'],
    ['a.b', 'a path'],
    ['date("2020-01-01")', 'a call'],
    ['segment', 'a known input'],
    ['Income', 'a known input data name'],
    ['3rd', 'not a word'],
  ])('does not quote %s (%s)', async (cellText) => {
    const { ops: out, diagnostics } = await normalize([
      { op: 'addDecision', key: 'tier', name: 'Tier', table: { inputs: [{ expr: 'segment', type: 'string' }], outputs: [{ name: 'tier', type: 'string' }], rules: [{ when: [cellText], then: ['"x"'] }] } },
    ]);
    expect(diagnostics).toEqual([]);
    expect((out[0] as Op<'addDecision'>).table!.rules[0].when).toEqual([cellText]);
  });

  it('does not quote a name the document knows (an input expression or a decision name)', async () => {
    const { diagnostics } = await normalize([{ op: 'addRule', decisionId: 'Decision_risk', when: ['-', '-'], then: ['Risk'] }]);
    expect(diagnostics).toEqual([]);
  });

  it('follows the batch: a column added earlier decides how later rules are repaired', async () => {
    const { ops: out } = await normalize([
      { op: 'addInput', decisionId: 'Decision_risk', at: 0, expr: 'segment', type: 'string' },
      { op: 'addRule', decisionId: 'Decision_risk', when: ['gold', '< 5', ''], then: ['ok'] },
    ]);
    expect(out[1]).toMatchObject({ when: ['"gold"', '< 5', '-'], then: ['"ok"'] });
  });

  it('uses the column id of updateRule cells and the rule of an existing table', async () => {
    const { ops: out } = await normalize([
      { op: 'updateRule', id: 'Rule_1', cells: [{ column: 'Output_1', text: 'critical' }, { column: 'Input_1', text: '= 7' }, { column: 'nope', text: 'x' }] },
      { op: 'updateRule', id: 'Rule_2', then: ['high'], note: 'n' },
    ]);
    expect(out[0]).toMatchObject({ cells: [{ column: 'Output_1', text: '"critical"' }, { column: 'Input_1', text: '7' }, { column: 'nope', text: 'x' }] });
    expect(out[1]).toMatchObject({ then: ['"high"'], note: 'n' });
  });

  it('stops following a table that the batch removed', async () => {
    const { ops: out } = await normalize([
      { op: 'removeDecision', id: 'Decision_risk' },
      { op: 'addRule', decisionId: 'Decision_risk', when: ['', ''], then: ['x'] },
    ]);
    expect(out[1]).toMatchObject({ when: ['', ''], then: ['x'] });
  });

  it('repaired ops apply and land as repaired cells', async () => {
    const definitions = await full();
    const { ops: repaired } = await normalize([{ op: 'addRule', decisionId: 'Decision_risk', when: ['= 70', ''], then: ['medium'] }], definitions);
    expect(applyDmnOps(definitions, repaired, counterIds()).ok).toBe(true);
    const rule = projectDmn(definitions, 'none').decisions[0].table!.rules.at(-1)!;
    expect(rule).toMatchObject({ when: ['70', '-'], then: ['"medium"'] });
  });

  it('quotes bare output values in a string column, on a new table, addOutput and updateOutput', async () => {
    const { ops: out, diagnostics } = await normalize([
      {
        op: 'addDecision',
        key: 'p',
        name: 'P',
        table: { inputs: [], outputs: [{ name: 'risk', type: 'string', values: ['high', '"mid"', 'low'] }], rules: [] },
      },
      { op: 'addOutput', decisionId: 'Decision_risk', name: 'tier', type: 'string', values: ['gold', 'silver'] },
      { op: 'updateOutput', id: 'Output_1', values: ['high', 'low'] },
    ]);
    expect((out[0] as Op<'addDecision'>).table!.outputs[0].values).toEqual(['"high"', '"mid"', '"low"']);
    expect((out[1] as Op<'addOutput'>).values).toEqual(['"gold"', '"silver"']);
    expect((out[2] as Op<'updateOutput'>).values).toEqual(['"high"', '"low"']);
    expect(diagnostics.map((d) => d.code)).toEqual(Array(6).fill('quoted'));
  });

  it('keeps the same op object when output values need no repair, and leaves number columns alone', async () => {
    const input = ops(
      { op: 'addOutput', decisionId: 'Decision_risk', name: 'tier', type: 'string', values: ['"a"'] },
      { op: 'addOutput', decisionId: 'Decision_risk', name: 'n', type: 'number', values: ['1', '2'] },
      { op: 'updateOutput', id: 'Output_1', values: [] },
    );
    const result = normalizeDmnOps(input, await full());
    expect(result.diagnostics).toEqual([]);
    result.ops.forEach((op, index) => expect(op).toBe(input[index]));
  });
});
