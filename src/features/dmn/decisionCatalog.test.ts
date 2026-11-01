import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { mapDecisionResult } from '@/lib/dmn/decisionLink';
import { listDecisions } from './decisionCatalog';

const fixture = (file: string) => readFileSync(path.resolve(__dirname, '../../lib/fixtures/dmn', file), 'utf8');

describe('listDecisions', () => {
  it('reads id, name and what a link needs from each decision, in document order', () => {
    const [risk, label] = listDecisions(fixture('full.dmn'));
    expect(risk).toMatchObject({ id: 'Decision_risk', name: 'Risk', logic: 'table', rules: 2 });
    expect(risk.table?.hitPolicy).toBe('FIRST');
    expect(risk.table?.outputs).toHaveLength(1);
    expect(label).toMatchObject({ id: 'Decision_label', name: 'Label', logic: 'literal' });
  });

  it('gives the shape the mapping of a Camunda 7 link reads', () => {
    const risk = listDecisions(fixture('full.dmn'))[0];
    expect(mapDecisionResult(risk.table?.hitPolicy, risk.table!.outputs, risk.table?.aggregation)).toBe('singleEntry');
  });

  it('defaults the hit policy to UNIQUE and reads an aggregation', () => {
    const xml = `<definitions xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/">
      <decision id="a" name="A"><decisionTable><output id="o" name="total"/></decisionTable></decision>
      <decision id="v" name="V"><variable name="tier"/><literalExpression><text>1</text></literalExpression></decision>
      <decision id="b"><decisionTable hitPolicy="COLLECT" aggregation="SUM"><output id="p"/></decisionTable></decision>
    </definitions>`;
    const [a, v, b] = listDecisions(xml);
    expect(v).toMatchObject({ logic: 'literal', literal: { variable: 'tier' } });
    expect(a.table).toMatchObject({ hitPolicy: 'UNIQUE', outputs: [{ name: 'total' }] });
    expect(b).toMatchObject({ name: '', table: { hitPolicy: 'COLLECT', aggregation: 'SUM' } });
  });

  it('returns nothing for text that is not XML, and for nothing', () => {
    expect(listDecisions('not xml <')).toEqual([]);
    expect(listDecisions(null)).toEqual([]);
    expect(listDecisions('')).toEqual([]);
  });
});
