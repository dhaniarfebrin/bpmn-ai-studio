// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseDmn } from './dmnModdle';
import { projectDmn, projectDmnJson, splitValues } from './dmnProject';

const read = (file: string) => readFileSync(path.resolve(__dirname, '../fixtures', file), 'utf8');

describe('projectDmn', () => {
  it('projects a table, a literal expression, a BKM and the input data', async () => {
    const { definitions } = await parseDmn(read('dmn/full.dmn'), 'none');
    expect(projectDmn(definitions, 'none')).toEqual({
      target: 'none',
      decisions: [
        {
          id: 'Decision_risk',
          name: 'Risk',
          logic: 'table',
          requires: { decisions: [], inputs: ['InputData_age', 'InputData_income'] },
          table: {
            hitPolicy: 'FIRST',
            inputs: [
              { id: 'Input_1', label: 'Age', expr: 'Age', type: 'number' },
              { id: 'Input_2', label: 'Income', expr: 'Income', type: 'number' },
            ],
            outputs: [{ id: 'Output_1', label: 'Risk', name: 'risk', type: 'string' }],
            rules: [
              { id: 'Rule_1', when: ['< 31', '< 1000'], then: ['"high"'] },
              { id: 'Rule_2', when: ['>= 25', ''], then: ['"low"'] },
            ],
          },
        },
        {
          id: 'Decision_label',
          name: 'Label',
          logic: 'literal',
          requires: { decisions: ['Decision_risk'], inputs: [] },
          literal: { text: 'if Risk = "high" then "Reject" else "Accept"', type: 'string' },
        },
      ],
      inputData: [
        { id: 'InputData_age', name: 'Age' },
        { id: 'InputData_income', name: 'Income' },
      ],
      other: [{ id: 'BKM_fmt', name: 'fmt', kind: 'businessKnowledgeModel' }],
    });
  });

  it('defaults the hit policy to UNIQUE and keeps rule notes, aggregation and hit policy of a migrated 1.1 file', async () => {
    const { definitions } = await parseDmn(read('camunda/dmn/dinner-decisions.dmn'), 'c7');
    const projection = projectDmn(definitions, 'c7');
    const [beverages, dish] = projection.decisions;
    expect(beverages.table?.hitPolicy).toBe('COLLECT');
    expect(dish.table?.hitPolicy).toBe('UNIQUE');
    expect(dish.table?.rules[3]).toEqual({ id: 'row-506282952-4', when: ['"Spring"', '[5..8]'], then: ['"Steak"'], note: 'Save money' });
    expect(beverages.requires).toEqual({ decisions: ['dish'], inputs: ['InputData_0pgvdj9'] });
    expect(projection.other).toEqual([{ id: 'KnowledgeSource_0b8hnqo', name: "Men's Cookbook", kind: 'knowledgeSource' }]);
    expect(projection.inputData.map((input) => input.id)).toEqual(['InputData_0rin549', 'InputData_1axnom3', 'InputData_0pgvdj9']);
  });

  it('lists a decision without table or literal logic as other', async () => {
    const xml = read('dmn/full.dmn').replace(/<literalExpression id="LE_1"[\s\S]*?<\/literalExpression>/, '');
    const { definitions } = await parseDmn(xml, 'none');
    const label = projectDmn(definitions, 'none').decisions[1];
    expect(label).toEqual({ id: 'Decision_label', name: 'Label', logic: 'other', requires: { decisions: ['Decision_risk'], inputs: [] } });
  });

  it('does not leak layout or engine attributes', async () => {
    const { definitions } = await parseDmn(read('dmn/c7.dmn'), 'c7');
    const json = projectDmnJson(definitions, 'c7');
    for (const word of ['camunda', 'historyTimeToLive', 'versionTag', 'bounds', 'Bounds', 'DMNShape', 'waypoint']) {
      expect(json).not.toContain(word);
    }
  });

  it('is byte-stable: same tree, same bytes, and a fixed key order', async () => {
    const first = projectDmnJson((await parseDmn(read('dmn/full.dmn'), 'none')).definitions, 'none');
    const second = projectDmnJson((await parseDmn(read('dmn/full.dmn'), 'none')).definitions, 'none');
    expect(second).toBe(first);
    expect(first).toBe(
      '{"target":"none","decisions":[{"id":"Decision_risk","name":"Risk","logic":"table","requires":{"decisions":[],"inputs":["InputData_age","InputData_income"]},"table":{"hitPolicy":"FIRST","inputs":[{"id":"Input_1","label":"Age","expr":"Age","type":"number"},{"id":"Input_2","label":"Income","expr":"Income","type":"number"}],"outputs":[{"id":"Output_1","label":"Risk","name":"risk","type":"string"}],"rules":[{"id":"Rule_1","when":["< 31","< 1000"],"then":["\\"high\\""]},{"id":"Rule_2","when":[">= 25",""],"then":["\\"low\\""]}]}},{"id":"Decision_label","name":"Label","logic":"literal","requires":{"decisions":["Decision_risk"],"inputs":[]},"literal":{"text":"if Risk = \\"high\\" then \\"Reject\\" else \\"Accept\\"","type":"string"}}],"inputData":[{"id":"InputData_age","name":"Age"},{"id":"InputData_income","name":"Income"}],"other":[{"id":"BKM_fmt","name":"fmt","kind":"businessKnowledgeModel"}]}',
    );
  });

  it('projects the same content after a round trip through serialize and parse', async () => {
    const { serializeDmn } = await import('./dmnModdle');
    const original = (await parseDmn(read('dmn/full.dmn'), 'none')).definitions;
    const again = (await parseDmn(await serializeDmn(original), 'none')).definitions;
    expect(projectDmnJson(again, 'none')).toBe(projectDmnJson(original, 'none'));
  });

  it('projects an empty definitions tree', async () => {
    const { emptyDefinitions } = await import('./dmnModdle');
    expect(projectDmn(emptyDefinitions('c8', 'x'), 'c8')).toEqual({ target: 'c8', decisions: [], inputData: [], other: [] });
  });

  it('projects output values, keeps a comma inside a string or brackets in one value, and leaves the key out when there are none', async () => {
    const { applyDmnOps } = await import('./dmnApply');
    const { emptyDefinitions } = await import('./dmnModdle');
    const { counterIds, ops } = await import('./testUtils');
    const definitions = emptyDefinitions('none', 'x');
    const result = applyDmnOps(
      definitions,
      ops({
        op: 'addDecision',
        key: 'd',
        name: 'D',
        table: { inputs: [], outputs: [{ name: 'a', values: ['"x, y"', '"z"'] }, { name: 'b', values: ['[1,2]', 'f(1,2)'] }, { name: 'c' }], rules: [] },
      }),
      counterIds(),
    );
    expect(result.ok).toBe(true);
    const outputs = projectDmn(definitions, 'none').decisions[0].table!.outputs;
    expect(outputs.map((output) => output.values)).toEqual([['"x, y"', '"z"'], ['[1,2]', 'f(1,2)'], undefined]);
    expect(Object.keys(outputs[2])).toEqual(['id', 'name']);
  });

  it('splits unary tests at top-level commas only', () => {
    expect(splitValues('"a","b" , "c\\"d,e"')).toEqual(['"a"', '"b"', '"c\\"d,e"']);
    expect(splitValues(' , ')).toEqual([]);
    expect(splitValues('')).toEqual([]);
  });
});
