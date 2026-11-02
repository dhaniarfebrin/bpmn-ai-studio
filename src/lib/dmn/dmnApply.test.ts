// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { ExecutionTarget } from '../bpmnModdle';
import { applyDmnOps } from './dmnApply';
import { collectIds } from './dmnIds';
import { HIT_POLICIES } from './dmnOps';
import { type DmnElement, emptyDefinitions, parseDmn, serializeDmn } from './dmnModdle';
import { projectDmn } from './dmnProject';
import { counterIds, loadFixture, ops } from './testUtils';

const apply = (definitions: DmnElement, ...raw: Record<string, unknown>[]) => applyDmnOps(definitions, ops(...raw), counterIds());
const applyOk = (definitions: DmnElement, ...raw: Record<string, unknown>[]) => {
  const result = apply(definitions, ...raw);
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.text}`);
  return result;
};
const decisionOf = (definitions: DmnElement, id: string) =>
  (definitions.drgElement as DmnElement[]).find((element) => element.id === id) as DmnElement;
const block = (xml: string, tag: string, id: string) =>
  new RegExp(`<${tag} id="${id}"[\\s\\S]*?</${tag}>`).exec(xml)?.[0];
const tableOf = (definitions: DmnElement, id: string) => projectDmn(definitions, 'none').decisions.find((d) => d.id === id)!.table!;

const LOAN = [
  { op: 'addInputData', key: 'age', name: 'Age', type: 'number' },
  { op: 'addInputData', key: 'income', name: 'Income', type: 'number' },
  {
    op: 'addDecision',
    key: 'risk',
    name: 'Risk',
    requires: { inputs: ['age', 'income'] },
    table: {
      hitPolicy: 'FIRST',
      inputs: [
        { label: 'Age', expr: 'age', type: 'number' },
        { label: 'Income', expr: 'income', type: 'number' },
      ],
      outputs: [{ label: 'Risk', name: 'risk', type: 'string' }],
      rules: [
        { when: ['< 18', '-'], then: ['"high"'], note: 'minor' },
        { when: ['>= 18', '< 1000'], then: ['"medium"'] },
        { when: ['-', '-'], then: ['"low"'] },
      ],
    },
  },
  { op: 'addDecision', key: 'label', name: 'Label', literal: { text: 'if risk = "high" then "No" else "Yes"', type: 'string' }, requires: { decisions: ['risk'] } },
];

describe('generate from empty definitions', () => {
  it.each(['none', 'c7', 'c8'] as ExecutionTarget[])('writes a model that parses with no warnings (%s)', async (target) => {
    const definitions = emptyDefinitions(target, 'Loan');
    const result = applyOk(definitions, ...LOAN);
    expect(result.created.map((entry) => entry.kind)).toEqual([
      'inputData', 'inputData', 'input', 'input', 'output', 'rule', 'rule', 'rule', 'decision', 'requirement', 'requirement', 'decision', 'requirement',
    ]);
    const xml = await serializeDmn(definitions);
    const reparsed = await parseDmn(xml, target);
    expect(reparsed.warnings).toEqual([]);
    const projection = projectDmn(reparsed.definitions, target);
    expect(projection.inputData).toEqual([
      { id: 'age', name: 'Age', type: 'number' },
      { id: 'income', name: 'Income', type: 'number' },
    ]);
    expect(projection.decisions.map((d) => [d.id, d.logic, d.requires])).toEqual([
      ['risk', 'table', { decisions: [], inputs: ['age', 'income'] }],
      ['label', 'literal', { decisions: ['risk'], inputs: [] }],
    ]);
    expect(projection.decisions[0].table?.hitPolicy).toBe('FIRST');
    expect(projection.decisions[0].table?.rules.map((rule) => [rule.when, rule.then, rule.note])).toEqual([
      [['< 18', '-'], ['"high"'], 'minor'],
      [['>= 18', '< 1000'], ['"medium"'], undefined],
      [['-', '-'], ['"low"'], undefined],
    ]);
    expect(projection.decisions[1].literal).toEqual({ text: 'if risk = "high" then "No" else "Yes"', type: 'string', variable: 'Label' });
  });

  it('gives every new node a shape and every requirement an edge', async () => {
    const definitions = emptyDefinitions('none', 'Loan');
    const result = applyOk(definitions, ...LOAN);
    expect(result.layout.shapes.sort()).toEqual(['age', 'income', 'label', 'risk']);
    expect(result.layout.edges).toHaveLength(3);
    const xml = await serializeDmn(definitions);
    expect(xml.match(/<dmndi:DMNShape /g)).toHaveLength(4);
    expect(xml.match(/<dmndi:DMNEdge /g)).toHaveLength(3);
  });

  it.each(HIT_POLICIES)('hit policy %s round-trips', async (hitPolicy) => {
    const definitions = emptyDefinitions('none', 'x');
    applyOk(
      definitions,
      { op: 'addDecision', key: 'd', name: 'D', table: { inputs: [{ expr: 'a' }], outputs: [{ name: 'o' }], rules: [{ when: ['1'], then: ['2'] }] } },
      { op: 'setHitPolicy', decisionId: 'd', hitPolicy, ...(hitPolicy === 'COLLECT' ? { aggregation: 'SUM' } : {}) },
    );
    const reparsed = await parseDmn(await serializeDmn(definitions), 'none');
    expect(reparsed.warnings).toEqual([]);
    const table = projectDmn(reparsed.definitions, 'none').decisions[0].table;
    expect(table?.hitPolicy).toBe(hitPolicy);
    expect(table?.aggregation).toBe(hitPolicy === 'COLLECT' ? 'SUM' : undefined);
  });
});

describe('untouched elements', () => {
  it('keep their moddle objects and their XML', async () => {
    const definitions = await loadFixture('dmn/full.dmn');
    const before = await serializeDmn(definitions);
    const label = decisionOf(definitions, 'Decision_label');
    const bkm = decisionOf(definitions, 'BKM_fmt');
    const inputData = decisionOf(definitions, 'InputData_age');
    const rule1 = (decisionOf(definitions, 'Decision_risk').decisionLogic as DmnElement).rule as DmnElement[];
    const firstRule = rule1[0];
    applyOk(definitions, { op: 'addRule', decisionId: 'Decision_risk', when: ['>= 50', '-'], then: ['"x"'] }, { op: 'renameDecision', id: 'Decision_risk', name: 'Risk 2' });
    const after = await serializeDmn(definitions);

    expect(decisionOf(definitions, 'Decision_label')).toBe(label);
    expect(decisionOf(definitions, 'BKM_fmt')).toBe(bkm);
    expect(decisionOf(definitions, 'InputData_age')).toBe(inputData);
    expect((decisionOf(definitions, 'Decision_risk').decisionLogic as DmnElement).rule).toBe(rule1);
    expect(rule1[0]).toBe(firstRule);
    expect(block(after, 'decision', 'Decision_label')).toBe(block(before, 'decision', 'Decision_label'));
    expect(block(after, 'businessKnowledgeModel', 'BKM_fmt')).toBe(block(before, 'businessKnowledgeModel', 'BKM_fmt'));
    expect(block(after, 'rule', 'Rule_1')).toBe(block(before, 'rule', 'Rule_1'));
    expect(block(after, 'dmndi:DMNShape', 'DS_risk')).toBe(block(before, 'dmndi:DMNShape', 'DS_risk'));
    expect(after).toContain('name="Risk 2"');
  });

  it('keep Camunda attributes of an existing decision', async () => {
    const definitions = await loadFixture('dmn/c7.dmn', 'c7');
    const before = await serializeDmn(definitions);
    const decision = projectDmn(definitions, 'c7').decisions[0];
    applyOk(definitions, { op: 'addRule', decisionId: decision.id, when: decision.table!.inputs.map(() => '-'), then: decision.table!.outputs.map(() => '"x"') });
    const after = await serializeDmn(definitions);
    expect(before).toContain('camunda:historyTimeToLive');
    expect(block(after, 'decision', decision.id)?.split('>')[0]).toBe(block(before, 'decision', decision.id)?.split('>')[0]);
  });
});

describe('ops on an existing table', () => {
  const fresh = () => loadFixture('dmn/full.dmn');

  it('addRule inserts at an index and the new rule is reported as created and changed', async () => {
    const definitions = await fresh();
    const result = applyOk(definitions, { op: 'addRule', decisionId: 'Decision_risk', at: 1, when: ['> 60', '-'], then: ['"senior"'], note: 'old' });
    const rules = tableOf(definitions, 'Decision_risk').rules;
    expect(rules.map((rule) => rule.id)).toEqual(['Rule_1', result.created[0].id, 'Rule_2']);
    expect(rules[1]).toMatchObject({ when: ['> 60', '-'], then: ['"senior"'], note: 'old' });
    expect(result.changed).toMatchObject({ decisions: ['Decision_risk'], rules: [result.created[0].id] });
  });

  it('updateRule changes whole sides, single cells by column id and the note', async () => {
    const definitions = await fresh();
    applyOk(
      definitions,
      { op: 'updateRule', id: 'Rule_1', when: ['< 20', '< 500'] },
      { op: 'updateRule', id: 'Rule_2', cells: [{ column: 'Input_1', text: '>= 30' }, { column: 'Output_1', text: '"mid"' }], note: 'adult' },
    );
    const rules = tableOf(definitions, 'Decision_risk').rules;
    expect(rules[0]).toMatchObject({ when: ['< 20', '< 500'], then: ['"high"'] });
    expect(rules[1]).toMatchObject({ when: ['>= 30', ''], then: ['"mid"'], note: 'adult' });
  });

  it('removeRule and moveRule', async () => {
    const definitions = await fresh();
    applyOk(definitions, { op: 'moveRule', id: 'Rule_2', to: 0 });
    expect(tableOf(definitions, 'Decision_risk').rules.map((rule) => rule.id)).toEqual(['Rule_2', 'Rule_1']);
    const result = applyOk(definitions, { op: 'removeRule', id: 'Rule_2' });
    expect(tableOf(definitions, 'Decision_risk').rules.map((rule) => rule.id)).toEqual(['Rule_1']);
    expect(result.removed).toEqual(expect.arrayContaining(['Rule_2', 'IE_2_1', 'OE_2_1']));
  });

  it('addInput adds an empty cell to every rule; removeInput drops the column and its cells', async () => {
    const definitions = await fresh();
    const added = applyOk(definitions, { op: 'addInput', decisionId: 'Decision_risk', at: 1, label: 'Score', expr: 'score', type: 'number' });
    let table = tableOf(definitions, 'Decision_risk');
    expect(table.inputs.map((input) => input.expr)).toEqual(['Age', 'score', 'Income']);
    expect(table.rules.map((rule) => rule.when)).toEqual([['< 31', '', '< 1000'], ['>= 25', '', '']]);
    expect(added.created[0]).toMatchObject({ kind: 'input' });

    applyOk(definitions, { op: 'removeInput', id: added.created[0].id });
    table = tableOf(definitions, 'Decision_risk');
    expect(table.rules.map((rule) => rule.when)).toEqual([['< 31', '< 1000'], ['>= 25', '']]);
  });

  it('updateInput, addOutput, updateOutput and removeOutput', async () => {
    const definitions = await fresh();
    const added = applyOk(
      definitions,
      { op: 'updateInput', id: 'Input_1', label: 'Years', expr: 'years', type: 'number' },
      { op: 'addOutput', decisionId: 'Decision_risk', name: 'score', type: 'number' },
      { op: 'updateOutput', id: 'Output_1', label: 'Level', name: 'level' },
    );
    let table = tableOf(definitions, 'Decision_risk');
    expect(table.inputs[0]).toMatchObject({ id: 'Input_1', label: 'Years', expr: 'years', type: 'number' });
    expect(table.outputs.map((output) => [output.name, output.label])).toEqual([['level', 'Level'], ['score', undefined]]);
    expect(table.rules[0].then).toEqual(['"high"', '']);

    applyOk(definitions, { op: 'removeOutput', id: added.created[0].id });
    table = tableOf(definitions, 'Decision_risk');
    expect(table.outputs).toHaveLength(1);
    expect(table.rules[0].then).toEqual(['"high"']);
  });

  it('renameDecision renames the literal variable that followed the name', async () => {
    const definitions = await fresh();
    applyOk(definitions, { op: 'addDecision', key: 'lit', name: 'Lit', literal: { text: '1' } }, { op: 'renameDecision', id: 'lit', name: 'Literal' });
    expect(projectDmn(definitions, 'none').decisions.find((d) => d.id === 'lit')).toMatchObject({ name: 'Literal', literal: { variable: 'Literal' } });
  });

  it('setLiteral edits a literal decision and refuses a table', async () => {
    const definitions = await fresh();
    applyOk(definitions, { op: 'setLiteral', decisionId: 'Decision_label', text: '"x"', type: 'string', variable: 'verdict' });
    expect(projectDmn(definitions, 'none').decisions.find((d) => d.id === 'Decision_label')?.literal).toEqual({ text: '"x"', type: 'string', variable: 'verdict' });
    const result = apply(definitions, { op: 'setLiteral', decisionId: 'Decision_risk', text: '1' });
    expect(result).toMatchObject({ ok: false, error: { code: 'wrongLogic', ids: ['Decision_risk'] } });
  });

  it('removeDecision drops its requirement edges in other decisions and its shapes', async () => {
    const definitions = await fresh();
    const result = applyOk(definitions, { op: 'removeDecision', id: 'Decision_risk' });
    const projection = projectDmn(definitions, 'none');
    expect(projection.decisions.map((d) => d.id)).toEqual(['Decision_label']);
    expect(projection.decisions[0].requires.decisions).toEqual([]);
    expect(result.removed).toEqual(expect.arrayContaining(['Decision_risk', 'IR_1', 'IR_2', 'IR_3', 'Rule_1']));
    const xml = await serializeDmn(definitions);
    expect(xml).not.toContain('DS_risk');
    expect(xml).not.toContain('DE_1');
    expect(xml).not.toContain('DE_3');
    expect(xml).toContain('DS_label');
    expect(xml).toContain('DE_4');
  });

  it('removeInputData drops the requirements on it', async () => {
    const definitions = await fresh();
    applyOk(definitions, { op: 'removeInputData', id: 'InputData_age' });
    const projection = projectDmn(definitions, 'none');
    expect(projection.inputData.map((entry) => entry.id)).toEqual(['InputData_income']);
    expect(projection.decisions[0].requires.inputs).toEqual(['InputData_income']);
  });

  it('addRequirement links decisions, input data and BKMs; twice is a no-op; removeRequirement unlinks', async () => {
    const definitions = await fresh();
    applyOk(definitions, { op: 'addDecision', key: 'extra', name: 'Extra', literal: { text: '1' } });
    const first = applyOk(
      definitions,
      { op: 'addRequirement', decisionId: 'extra', requiredId: 'Decision_risk' },
      { op: 'addRequirement', decisionId: 'extra', requiredId: 'InputData_age' },
      { op: 'addRequirement', decisionId: 'extra', requiredId: 'BKM_fmt' },
    );
    expect(first.created.map((entry) => entry.kind)).toEqual(['requirement', 'requirement', 'requirement']);
    expect(first.layout.edges).toHaveLength(3);
    const again = applyOk(definitions, { op: 'addRequirement', decisionId: 'extra', requiredId: 'Decision_risk' });
    expect(again.created).toEqual([]);
    expect(projectDmn(definitions, 'none').decisions.find((d) => d.id === 'extra')?.requires).toEqual({ decisions: ['Decision_risk'], inputs: ['InputData_age'] });

    const removed = applyOk(definitions, { op: 'removeRequirement', decisionId: 'extra', requiredId: 'Decision_risk' });
    expect(removed.removed).toHaveLength(1);
    expect(projectDmn(definitions, 'none').decisions.find((d) => d.id === 'extra')?.requires.decisions).toEqual([]);
  });
});

describe('errors', () => {
  const failure = async (...raw: Record<string, unknown>[]) => {
    const definitions = await loadFixture('dmn/full.dmn');
    const result = apply(definitions, ...raw);
    if (result.ok) throw new Error('expected a failure');
    return result.error;
  };

  it.each([
    ['removeDecision on an unknown id', { op: 'removeDecision', id: 'nope' }, 'notFound', ['nope']],
    ['removeDecision on input data', { op: 'removeDecision', id: 'InputData_age' }, 'notFound', ['InputData_age']],
    ['updateRule on an unknown rule', { op: 'updateRule', id: 'Rule_9', note: 'x' }, 'notFound', ['Rule_9']],
    ['updateInput on an output id', { op: 'updateInput', id: 'Output_1', label: 'x' }, 'notFound', ['Output_1']],
    ['updateRule with an unknown column', { op: 'updateRule', id: 'Rule_1', cells: [{ column: 'Col_9', text: '1' }] }, 'notFound', ['Col_9']],
    ['addRule with too few cells', { op: 'addRule', decisionId: 'Decision_risk', when: ['1'], then: ['"x"'] }, 'arity', ['Decision_risk']],
    ['addRule with too many cells', { op: 'addRule', decisionId: 'Decision_risk', when: ['1', '2'], then: ['"x"', '"y"'] }, 'arity', ['Decision_risk']],
    ['updateRule with wrong arity', { op: 'updateRule', id: 'Rule_1', then: [] }, 'arity', ['Rule_1']],
    ['addRule on a literal decision', { op: 'addRule', decisionId: 'Decision_label', when: [], then: [] }, 'wrongLogic', ['Decision_label']],
    ['removeOutput of the only output', { op: 'removeOutput', id: 'Output_1' }, 'lastOutput', ['Output_1']],
    ['addDecision with a taken key', { op: 'addDecision', key: 'Decision_risk', name: 'x', literal: { text: '1' } }, 'idTaken', ['Decision_risk']],
    ['addInputData with a bad key', { op: 'addInputData', key: 'has space', name: 'x' }, 'idInvalid', ['has space']],
    ['aggregation without COLLECT', { op: 'setHitPolicy', decisionId: 'Decision_risk', hitPolicy: 'FIRST', aggregation: 'SUM' }, 'invalid', ['Decision_risk']],
    ['requirement on an unknown id', { op: 'addRequirement', decisionId: 'Decision_label', requiredId: 'ghost' }, 'notFound', ['ghost']],
    ['requirement cycle', { op: 'addRequirement', decisionId: 'Decision_risk', requiredId: 'Decision_label' }, 'cycle', ['Decision_risk', 'Decision_label']],
    ['self requirement', { op: 'addRequirement', decisionId: 'Decision_risk', requiredId: 'Decision_risk' }, 'cycle', ['Decision_risk', 'Decision_risk']],
    ['removeRequirement that does not exist', { op: 'removeRequirement', decisionId: 'Decision_risk', requiredId: 'Decision_label' }, 'notFound', ['Decision_risk', 'Decision_label']],
    ['addDecision requiring a missing input', { op: 'addDecision', key: 'z', name: 'Z', literal: { text: '1' }, requires: { inputs: ['ghost'] } }, 'notFound', ['ghost']],
  ])('%s', async (_label, op, code, ids) => {
    const error = await failure(op);
    expect(error).toMatchObject({ code, ids, opIndex: 0 });
    expect(error.text.length).toBeGreaterThan(0);
  });

  it('refuses a batch with a reply op and changes nothing', async () => {
    const definitions = await loadFixture('dmn/full.dmn');
    const before = await serializeDmn(definitions);
    const result = apply(definitions, { op: 'removeRule', id: 'Rule_1' }, { op: 'clarify', question: 'Which table?' });
    expect(result).toMatchObject({ ok: false, error: { code: 'notApplicable', opIndex: 1 } });
    expect(await serializeDmn(definitions)).toBe(before);
  });

  it('rolls the whole batch back when a later op fails', async () => {
    const definitions = await loadFixture('dmn/full.dmn');
    const before = await serializeDmn(definitions);
    const risk = decisionOf(definitions, 'Decision_risk');
    const rules = (risk.decisionLogic as DmnElement).rule as DmnElement[];
    const names = rules.slice();
    const result = apply(
      definitions,
      { op: 'addInput', decisionId: 'Decision_risk', expr: 'x' },
      { op: 'addRule', decisionId: 'Decision_risk', when: ['1', '2', '3'], then: ['"x"'] },
      { op: 'removeDecision', id: 'Decision_label' },
      { op: 'renameDecision', id: 'Decision_risk', name: 'Changed' },
      { op: 'removeRule', id: 'Rule_404' },
    );
    expect(result).toMatchObject({ ok: false, error: { code: 'notFound', opIndex: 4 } });
    expect(await serializeDmn(definitions)).toBe(before);
    expect(decisionOf(definitions, 'Decision_risk')).toBe(risk);
    expect((risk.decisionLogic as DmnElement).rule).toEqual(names);
  });
});

describe('ids', () => {
  it('derives a decision id from the name, unique; uses a key as given', async () => {
    const definitions = emptyDefinitions('none', 'x');
    const result = applyOk(
      definitions,
      { op: 'addDecision', name: 'Risiko kredit', literal: { text: '1' } },
      { op: 'addDecision', name: 'Risiko Kredit', literal: { text: '2' } },
      { op: 'addDecision', key: 'myKey', name: 'Whatever', literal: { text: '3' } },
      { op: 'addInputData', name: 'Risiko kredit' },
    );
    expect(result.created.map((entry) => entry.id)).toEqual(['risikoKredit', 'risikoKredit2', 'myKey', 'risikoKredit3']);
  });

  it('gives every rule, input and output a stable id the next batch can target', async () => {
    const definitions = emptyDefinitions('none', 'x');
    const first = applyOk(definitions, ...LOAN.slice(0, 3));
    const ids = (kind: string) => first.created.filter((entry) => entry.kind === kind).map((entry) => entry.id);
    expect(ids('rule')).toHaveLength(3);
    const [rule] = ids('rule');
    const [input] = ids('input');
    applyOk(definitions, { op: 'updateRule', id: rule, cells: [{ column: input, text: '< 21' }] });
    expect(tableOf(definitions, 'risk').rules[0].when[0]).toBe('< 21');
    expect(tableOf(definitions, 'risk').rules.map((r) => r.id)).toEqual(ids('rule'));
  });

  it('never reuses an id that exists anywhere in the tree', async () => {
    const definitions = await loadFixture('dmn/full.dmn');
    const clash = applyOk(definitions, { op: 'addDecision', name: 'Input 1', literal: { text: '1' } }).created[0].id;
    expect(clash).toBe('input1');
    expect(collectIds(definitions).has('Input_1')).toBe(true);
    // A suffix generator that first offers a taken suffix: the clash is skipped, not reused.
    let n = 0;
    const source = { newId: () => (n++ === 0 ? '1' : `n${n}`) };
    const rule = applyDmnOps(definitions, ops({ op: 'addRule', decisionId: 'Decision_risk', when: ['1', '2'], then: ['"x"'] }), source);
    expect(rule.ok && rule.created[0].id).toBe('Rule_n2');
  });

describe('output values', () => {
  const RANKED = {
    op: 'addDecision',
    key: 'risk',
    name: 'Risk',
    table: {
      hitPolicy: 'PRIORITY',
      inputs: [{ expr: 'amount', type: 'number' }],
      outputs: [{ name: 'risk', type: 'string', values: ['"high"', ' "mid" ', '', '"low"'] }],
      rules: [{ when: ['> 1'], then: ['"low"'] }],
    },
  };

  it('writes the values as one outputValues text on a new table and reads them back', async () => {
    const definitions = emptyDefinitions('c8', 'x');
    applyOk(definitions, RANKED);
    const xml = await serializeDmn(definitions);
    expect(xml).toMatch(/<(?:dmn:)?outputValues id="[^"]+">\s*<(?:dmn:)?text>"high","mid","low"<\/(?:dmn:)?text>/);
    expect(tableOf(definitions, 'risk').outputs[0].values).toEqual(['"high"', '"mid"', '"low"']);
    const reparsed = await parseDmn(xml, 'c8');
    expect(reparsed.warnings).toEqual([]);
    expect(tableOf(reparsed.definitions, 'risk').outputs[0].values).toEqual(['"high"', '"mid"', '"low"']);
  });

  it('sets values on addOutput, replaces them on updateOutput and clears them with []', async () => {
    const definitions = emptyDefinitions('none', 'x');
    const created = applyOk(definitions, { ...RANKED, table: { ...RANKED.table, outputs: [{ name: 'risk', type: 'string' }] } });
    const [output] = created.created.filter((entry) => entry.kind === 'output');
    expect(tableOf(definitions, 'risk').outputs[0].values).toBeUndefined();
    const added = applyOk(definitions, { op: 'addOutput', decisionId: 'risk', name: 'tier', values: ['"a"', '"b"'] });
    expect(tableOf(definitions, 'risk').outputs[1].values).toEqual(['"a"', '"b"']);
    expect(added.changed.outputs).toHaveLength(1);
    const first = applyOk(definitions, { op: 'updateOutput', id: output.id, values: ['"x"', '"y"'] });
    expect(first.changed.outputs).toEqual([output.id]);
    expect(tableOf(definitions, 'risk').outputs[0].values).toEqual(['"x"', '"y"']);
    expect((await serializeDmn(definitions)).match(/outputValues id=/g)).toHaveLength(2);
    const replaced = applyOk(definitions, { op: 'updateOutput', id: output.id, values: ['"z"'] });
    expect(replaced.removed.length).toBeGreaterThan(0);
    expect(tableOf(definitions, 'risk').outputs[0].values).toEqual(['"z"']);
    applyOk(definitions, { op: 'updateOutput', id: output.id, values: [] });
    expect(tableOf(definitions, 'risk').outputs[0].values).toBeUndefined();
    expect((await serializeDmn(definitions)).match(/outputValues id=/g)).toHaveLength(1);
  });

  it('leaves the values alone when updateOutput has no "values"', () => {
    const definitions = emptyDefinitions('none', 'x');
    const [output] = applyOk(definitions, RANKED).created.filter((entry) => entry.kind === 'output');
    applyOk(definitions, { op: 'updateOutput', id: output.id, label: 'Risk level' });
    expect(tableOf(definitions, 'risk').outputs[0].values).toHaveLength(3);
  });

  it('rolls the values back when a later op of the batch fails', async () => {
    const definitions = emptyDefinitions('none', 'x');
    const [output] = applyOk(definitions, RANKED).created.filter((entry) => entry.kind === 'output');
    const before = await serializeDmn(definitions);
    const result = apply(
      definitions,
      { op: 'updateOutput', id: output.id, values: ['"only"'] },
      { op: 'removeRule', id: 'nope' },
    );
    expect(result.ok).toBe(false);
    expect(await serializeDmn(definitions)).toBe(before);
  });
});
});
