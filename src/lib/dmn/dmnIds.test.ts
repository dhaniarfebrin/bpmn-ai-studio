// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { collectIds, deriveNamedId, locateId, ncNameFromText, newElementId, uniqueId } from './dmnIds';
import { emptyDefinitions } from './dmnModdle';
import { loadFixture } from './testUtils';

describe('ncNameFromText', () => {
  it.each([
    ['Risiko kredit', 'risikoKredit'],
    ['Risk', 'risk'],
    ['Skor Kredit (v2)', 'skorKreditV2'],
    ['Keputusan Pinjaman Éxtra', 'keputusanPinjamanExtra'],
    ['2nd tier', 'd2ndTier'],
    ['   ', 'decision'],
    ['!!!', 'decision'],
  ])('%s -> %s', (text, id) => expect(ncNameFromText(text, 'decision')).toBe(id));
});

describe('ids', () => {
  it('uniqueId adds a number, newElementId a random suffix and remembers it', () => {
    expect(uniqueId(new Set(['risk', 'risk2']), 'risk')).toBe('risk3');
    const used = new Set<string>();
    const id = newElementId(used, 'Rule');
    expect(id).toMatch(/^Rule_[a-z0-9]+$/);
    expect(used.has(id)).toBe(true);
    let n = 0;
    const source = { newId: () => (n++ < 1 ? 'same' : 'other') };
    const taken = new Set(['Rule_same']);
    expect(newElementId(taken, 'Rule', source)).toBe('Rule_other');
  });

  it('deriveNamedId avoids ids already in the tree', async () => {
    const definitions = await loadFixture('dmn/full.dmn');
    expect(deriveNamedId(collectIds(definitions), 'Risk', 'decision')).toBe('risk');
    expect(deriveNamedId(new Set(['risk']), 'Risk', 'decision')).toBe('risk2');
  });

  it('collectIds finds ids at every depth, including entries and DI', async () => {
    const ids = collectIds(await loadFixture('dmn/full.dmn'));
    for (const id of ['Definitions_1', 'Decision_risk', 'Input_1', 'IE_1', 'Rule_2', 'IE_2_1', 'OE_1_1', 'DS_risk', 'DE_4', 'FP_1']) {
      expect(ids.has(id)).toBe(true);
    }
  });

  it('locateId tells decisions, rules, columns and input data apart', async () => {
    const definitions = await loadFixture('dmn/full.dmn');
    expect(locateId(definitions, 'Decision_risk')).toEqual({ kind: 'decision', id: 'Decision_risk', decisionId: 'Decision_risk' });
    expect(locateId(definitions, 'Rule_2')).toEqual({ kind: 'rule', id: 'Rule_2', decisionId: 'Decision_risk' });
    expect(locateId(definitions, 'Input_2')).toEqual({ kind: 'input', id: 'Input_2', decisionId: 'Decision_risk' });
    expect(locateId(definitions, 'Output_1')).toEqual({ kind: 'output', id: 'Output_1', decisionId: 'Decision_risk' });
    expect(locateId(definitions, 'InputData_age')).toEqual({ kind: 'inputData', id: 'InputData_age' });
    expect(locateId(definitions, 'BKM_fmt')).toBeUndefined();
    expect(locateId(definitions, 'nope')).toBeUndefined();
    expect(locateId(emptyDefinitions('none', 'x'), 'Decision_risk')).toBeUndefined();
  });
});
