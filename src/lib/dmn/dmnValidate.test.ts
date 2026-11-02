// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ExecutionTarget } from '../bpmnModdle';
import { parseDmn } from './dmnModdle';
import { type DmnIssue, validateDmn, validateDmnXml } from './dmnValidate';

const fixture = (file: string) => readFileSync(path.resolve(__dirname, '../fixtures/dmn', file), 'utf8');

const NS =
  'xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/" xmlns:camunda="http://camunda.org/schema/1.0/dmn" xmlns:zeebe="http://camunda.org/schema/zeebe/1.0"';

interface TableOptions {
  hitPolicy?: string;
  rules?: string;
  inputs?: string;
  outputs?: string;
  decisionAttrs?: string;
}

/** One decision with a table; the defaults are valid. */
function tableXml(options: TableOptions = {}, extra = ''): string {
  const {
    hitPolicy = 'FIRST',
    inputs = '<input id="In1"><inputExpression id="IE1" typeRef="number"><text>Age</text></inputExpression></input>',
    outputs = '<output id="Out1" name="risk" typeRef="string" />',
    rules = '<rule id="R1"><inputEntry id="R1i"><text>&lt; 18</text></inputEntry><outputEntry id="R1o"><text>"high"</text></outputEntry></rule>',
    decisionAttrs = 'camunda:historyTimeToLive="180"',
  } = options;
  return `<?xml version="1.0" encoding="UTF-8"?>
<definitions ${NS} id="Defs" name="T" namespace="http://example.org/dmn">
  <inputData id="Age" name="Age" />
  <decision id="Dec1" name="Risk" ${decisionAttrs}>
    <informationRequirement id="IR1"><requiredInput href="#Age" /></informationRequirement>
    <decisionTable id="Table1" hitPolicy="${hitPolicy}">${inputs}${outputs}${rules}</decisionTable>
  </decision>${extra}
</definitions>`;
}

const literalXml = (text: string, attrs = '', extra = '') => `<?xml version="1.0" encoding="UTF-8"?>
<definitions ${NS} id="Defs" name="T" namespace="http://example.org/dmn">
  <inputData id="Age" name="Age" />
  <decision id="Dec1" name="Label" camunda:historyTimeToLive="180">
    <informationRequirement id="IR1"><requiredInput href="#Age" /></informationRequirement>
    <literalExpression id="LE1" typeRef="string"${attrs}><text>${text}</text></literalExpression>
  </decision>${extra}
</definitions>`;

const BKM_LITERAL = `
  <businessKnowledgeModel id="Bkm1" name="fmt">
    <encapsulatedLogic id="FD1"><formalParameter id="FP1" name="x" typeRef="string" /><literalExpression id="LE2"><text>upper case(x)</text></literalExpression></encapsulatedLogic>
  </businessKnowledgeModel>`;

const BKM_TABLE = `
  <businessKnowledgeModel id="Bkm1" name="fmt">
    <encapsulatedLogic id="FD1"><formalParameter id="FP1" name="x" typeRef="string" /><decisionTable id="BT1"><input id="BI1"><inputExpression id="BIE1"><text>x</text></inputExpression></input><output id="BO1" /></decisionTable></encapsulatedLogic>
  </businessKnowledgeModel>`;

const SERVICE = '\n  <decisionService id="Svc1" name="svc"><outputDecision href="#Dec1" /></decisionService>';

const run = (xml: string, target: ExecutionTarget) => validateDmnXml(xml, target);
const codes = (issues: DmnIssue[]) => issues.map((issue) => issue.code);

describe('fixtures', () => {
  it.each([
    ['full.dmn', 'none'],
    ['nodi.dmn', 'none'],
    ['c7.dmn', 'c7'],
    ['c8.dmn', 'c8'],
  ] as const)('%s has no error', async (file, target) => {
    const issues = await run(fixture(file), target);
    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([]);
  });

  it('only warns about the BKM and the missing history time to live in the C7 fixture', async () => {
    const issues = await run(fixture('c7.dmn'), 'c7');
    expect(codes(issues).sort()).toEqual(['c7-bkm-not-executable', 'c7-history-ttl-missing']);
    expect(issues.every((issue) => issue.severity === 'warning')).toBe(true);
  });

  it('reports a file that is not DMN as one parse error', async () => {
    expect(await run('<nope/>', 'none')).toMatchObject([{ severity: 'error', code: 'parse-error' }]);
  });
});

describe('structure', () => {
  it('accepts a valid table on every target', async () => {
    for (const target of ['none', 'c7', 'c8'] as const) {
      expect(await run(tableXml(), target)).toEqual([]);
    }
  });

  it('flags a duplicate id (built tree; moddle drops a duplicate on parse)', async () => {
    const { definitions } = await parseDmn(tableXml(), 'none');
    (definitions.drgElement as { id: string }[])[1].id = 'Age';
    expect(validateDmn(definitions, 'none')).toContainEqual(expect.objectContaining({ severity: 'error', code: 'duplicate-id', ids: ['Age'] }));
    const parsed = await run(tableXml({ outputs: '<output id="Dec1" name="risk" />' }), 'none');
    expect(parsed[0]).toMatchObject({ severity: 'error', code: 'moddle-warning', text: expect.stringContaining('duplicate ID') });
  });

  it('flags an id that is not an NCName (moddle drops such an element on parse, a built tree keeps it)', async () => {
    const { definitions } = await parseDmn(tableXml(), 'none');
    const decision = (definitions.drgElement as { id: string }[])[1];
    decision.id = '1 bad';
    expect(validateDmn(definitions, 'none')).toContainEqual(expect.objectContaining({ severity: 'error', code: 'invalid-id', ids: ['1 bad'] }));
    const parsed = await run(tableXml().replace('id="Out1"', 'id="1 bad"'), 'none');
    expect(parsed[0]).toMatchObject({ severity: 'error', code: 'moddle-warning', text: expect.stringContaining('illegal ID <1 bad>') });
  });

  it('flags a table without an output column', async () => {
    const issues = await run(tableXml({ outputs: '', rules: '' }), 'none');
    expect(codes(issues)).toEqual(['table-no-output']);
  });

  it('flags a rule whose cell counts do not match the columns', async () => {
    const rules = '<rule id="R1"><inputEntry id="a"><text>1</text></inputEntry><inputEntry id="b"><text>2</text></inputEntry><outputEntry id="c"><text>"x"</text></outputEntry></rule>';
    const issues = await run(tableXml({ rules }), 'none');
    expect(issues).toContainEqual(expect.objectContaining({ severity: 'error', code: 'entry-count', ids: ['R1', 'Table1'] }));
  });

  it('flags a requirement that points at a missing element', async () => {
    const issues = await run(tableXml().replace('href="#Age"', 'href="#Ghost"'), 'none');
    expect(issues).toContainEqual(expect.objectContaining({ severity: 'error', code: 'dangling-reference', ids: ['Dec1', 'Ghost'] }));
  });

  it('leaves a reference to another file alone', async () => {
    const issues = await run(tableXml().replace('href="#Age"', 'href="other.dmn#Age"'), 'none');
    expect(codes(issues)).not.toContain('dangling-reference');
  });
});

describe('FEEL', () => {
  it('flags a syntax error in an input cell', async () => {
    const rules = '<rule id="R1"><inputEntry id="a"><text>&lt; </text></inputEntry><outputEntry id="b"><text>"x"</text></outputEntry></rule>';
    const issues = await run(tableXml({ rules }), 'none');
    expect(issues).toContainEqual(expect.objectContaining({ severity: 'error', code: 'feel-syntax', ids: ['a'] }));
  });

  it('flags a syntax error in an output cell, an input expression and a literal expression', async () => {
    const rules = '<rule id="R1"><inputEntry id="a"><text>-</text></inputEntry><outputEntry id="b"><text>1 +</text></outputEntry></rule>';
    const inputs = '<input id="In1"><inputExpression id="IE1"><text>Age +</text></inputExpression></input>';
    const table = await run(tableXml({ rules, inputs }), 'none');
    expect(table.filter((i) => i.code === 'feel-syntax').flatMap((i) => i.ids).sort()).toEqual(['IE1', 'b']);
    const literal = await run(literalXml('if Age &gt;'), 'none');
    expect(literal).toContainEqual(expect.objectContaining({ code: 'feel-syntax', ids: ['LE1'] }));
  });

  it('accepts "-", empty cells, names with spaces and ranges', async () => {
    const inputs = '<input id="In1"><inputExpression id="IE1"><text>Credit Score</text></inputExpression></input>';
    const rules = ['-', '', '[1..5]', '&lt; 3, &gt; 10', 'not(7)']
      .map((cell, i) => `<rule id="R${i}"><inputEntry id="c${i}"><text>${cell}</text></inputEntry><outputEntry id="o${i}"><text>"x"</text></outputEntry></rule>`)
      .join('');
    const xml = tableXml({ inputs, rules }).replace('<inputData id="Age" name="Age" />', '<inputData id="Age" name="Credit Score" />');
    expect(await run(xml, 'none')).toEqual([]);
  });

  it('does not lint a cell in another expression language', async () => {
    const rules = '<rule id="R1"><inputEntry id="a"><text>&lt; </text></inputEntry><outputEntry id="b"><text>"x"</text></outputEntry></rule>'.replace('<inputEntry id="a">', '<inputEntry id="a" expressionLanguage="juel">');
    expect(codes(await run(tableXml({ rules }), 'c7'))).not.toContain('feel-syntax');
  });

  it('warns on a first item read with [0]', async () => {
    const issues = await run(literalXml('items[0]'), 'none');
    expect(issues).toContainEqual(expect.objectContaining({ severity: 'warning', code: 'feel-lint', ids: ['LE1'] }));
  });
});

describe('engine rules', () => {
  it('none: no engine rule fires', async () => {
    const xml = tableXml({ hitPolicy: 'PRIORITY', decisionAttrs: '' }, BKM_TABLE + SERVICE);
    expect((await run(xml, 'none')).filter((issue) => issue.code.startsWith('c'))).toEqual([]);
    expect(codes(await run(xml, 'none'))).toEqual(['hit-policy-no-output-values']);
  });

  it('c7: a decision without history time to live is a warning', async () => {
    const issues = await run(tableXml({ decisionAttrs: '' }), 'c7');
    expect(issues).toEqual([expect.objectContaining({ severity: 'warning', code: 'c7-history-ttl-missing', ids: ['Dec1'] })]);
    expect(await run(tableXml({ decisionAttrs: '' }), 'c8')).toEqual([]);
  });

  it('c7: BKM and decision service are not executable (warning)', async () => {
    const issues = await run(tableXml({}, BKM_LITERAL + SERVICE), 'c7');
    expect(issues).toEqual([
      expect.objectContaining({ severity: 'warning', code: 'c7-bkm-not-executable', ids: ['Bkm1'] }),
      expect.objectContaining({ severity: 'warning', code: 'c7-decision-service-not-executable', ids: ['Svc1'] }),
    ]);
  });

  it.each(['PRIORITY', 'OUTPUT ORDER'])('c7: hit policy %s is unsupported (warning), with no ranking warning on top', async (hitPolicy) => {
    const xml = tableXml({ hitPolicy });
    expect(await run(xml, 'c7')).toEqual([expect.objectContaining({ severity: 'warning', code: 'c7-hit-policy-unsupported', ids: ['Table1', 'Dec1'] })]);
  });

  describe('ranking without output values', () => {
    const OUT_VALUES = '<output id="Out1" name="risk" typeRef="string"><outputValues id="OV1"><text>"high","low"</text></outputValues></output>';
    const BLANK_VALUES = '<output id="Out1" name="risk" typeRef="string"><outputValues id="OV1"><text> </text></outputValues></output>';

    it.each(['c8', 'none'] as const)('%s: PRIORITY and OUTPUT ORDER without values warn', async (target) => {
      for (const hitPolicy of ['PRIORITY', 'OUTPUT ORDER']) {
        const issues = await run(tableXml({ hitPolicy }), target);
        expect(issues).toEqual([
          expect.objectContaining({
            severity: 'warning',
            code: 'hit-policy-no-output-values',
            ids: ['Table1', 'Dec1'],
            params: { name: 'Risk', policy: hitPolicy },
          }),
        ]);
      }
    });

    it('does not warn when an output has values', async () => {
      for (const target of ['c8', 'none', 'c7'] as const) {
        expect(codes(await run(tableXml({ hitPolicy: 'PRIORITY', outputs: OUT_VALUES }), target)).filter((code) => code === 'hit-policy-no-output-values')).toEqual([]);
      }
      const second = '<output id="Out0" name="a" typeRef="string" />' + OUT_VALUES;
      const rule = '<rule id="R1"><inputEntry id="R1i"><text>&lt; 18</text></inputEntry><outputEntry id="R1a"><text>"x"</text></outputEntry><outputEntry id="R1o"><text>"high"</text></outputEntry></rule>';
      expect(await run(tableXml({ hitPolicy: 'OUTPUT ORDER', outputs: second, rules: rule }), 'c8')).toEqual([]);
    });

    it('treats blank values as none', async () => {
      expect(codes(await run(tableXml({ hitPolicy: 'PRIORITY', outputs: BLANK_VALUES }), 'c8'))).toEqual(['hit-policy-no-output-values']);
    });

    it('does not warn for the other hit policies', async () => {
      for (const hitPolicy of ['UNIQUE', 'FIRST', 'ANY', 'COLLECT', 'RULE ORDER']) {
        expect(await run(tableXml({ hitPolicy }), 'c8')).toEqual([]);
        expect(await run(tableXml({ hitPolicy }), 'none')).toEqual([]);
      }
    });
  });

  it('c8: a BKM with a literal body is fine, a table body is a warning', async () => {
    expect(await run(tableXml({}, BKM_LITERAL), 'c8')).toEqual([]);
    expect(await run(tableXml({}, BKM_TABLE), 'c8')).toEqual([
      expect.objectContaining({ severity: 'warning', code: 'c8-bkm-literal-only', ids: ['Bkm1'] }),
    ]);
  });

  it('c8: another expression language is a warning, FEEL names are fine', async () => {
    expect(await run(literalXml('1', ' expressionLanguage="juel"'), 'c8')).toEqual([
      expect.objectContaining({ severity: 'warning', code: 'c8-feel-only', ids: ['LE1'] }),
    ]);
    expect(await run(literalXml('1', ' expressionLanguage="https://www.omg.org/spec/DMN/20191111/FEEL/"'), 'c8')).toEqual([]);
    expect(await run(literalXml('1', ' expressionLanguage="juel"'), 'c7')).toEqual([]);
  });

  it('never turns an engine rule into an error', async () => {
    const xml = tableXml({ hitPolicy: 'PRIORITY', decisionAttrs: '' }, BKM_TABLE + SERVICE);
    for (const target of ['c7', 'c8'] as const) {
      expect((await run(xml, target)).filter((issue) => issue.severity === 'error')).toEqual([]);
    }
  });
});
