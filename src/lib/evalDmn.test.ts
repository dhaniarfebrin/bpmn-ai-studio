import { describe, expect, it } from 'vitest';
import dmnJson from '../../eval/dmn.json';
import routingJson from '../../eval/routing.json';
import {
  buildBaseXml,
  routingSummary,
  scoreChain,
  scoreDmn,
  selectionIds,
  textLanguage,
  validateDmnCases,
  type DmnCase,
  type DmnView,
  type RouteRow,
} from '../../eval/dmn';
import { parseDmn } from './dmn/dmnModdle';
import { projectDmn, type DmnProjection } from './dmn/dmnProject';

// Key-free unit tests for the live DMN eval (eval/dmn.ts) and its shipped dataset.

const { bases, cases, chains } = validateDmnCases(dmnJson);

const table = (rules: [string[], string[]][], hitPolicy = 'FIRST'): DmnProjection => ({
  target: 'c7',
  inputData: [],
  other: [],
  decisions: [
    {
      id: 'discount',
      name: 'Discount',
      logic: 'table',
      requires: { decisions: [], inputs: [] },
      table: {
        hitPolicy,
        inputs: [{ id: 'i1', expr: 'tier' }],
        outputs: [{ id: 'o1', name: 'discount' }],
        rules: rules.map(([when, then], index) => ({ id: `r${index}`, when, then })),
      },
    },
  ],
});

const view = (over: Partial<DmnView> = {}): DmnView => ({
  kind: 'applied',
  summary: 'Added a platinum tier.',
  after: table([[['"gold"'], ['0.1']], [['"silver"'], ['0.05']], [['"platinum"'], ['0.2']], [['-'], ['0']]]),
  issues: [],
  schemaRetry: false,
  correction: false,
  correctionApply: false,
  correctionFeel: false,
  correctionRanking: false,
  repairs: 0,
  calls: 1,
  ms: 10,
  ...over,
});

const addRule = cases.find((c) => c.id === 'edit-en-add-rule') as DmnCase;

describe('the shipped dmn.json', () => {
  it('has cases in both languages, edits and a question-back case', () => {
    expect(cases.length).toBeGreaterThanOrEqual(10);
    expect(new Set(cases.map((c) => c.locale))).toEqual(new Set(['en', 'id']));
    expect(cases.some((c) => c.base)).toBe(true);
    expect(cases.some((c) => c.expect.kind === 'clarify')).toBe(true);
    expect(chains.length).toBeGreaterThanOrEqual(3);
  });

  it('builds every base and resolves every selection', async () => {
    for (const c of cases) {
      if (!c.base) continue;
      const { definitions } = await parseDmn(await buildBaseXml(bases[c.base]), c.target);
      const ids = selectionIds(projectDmn(definitions, c.target), c.selection);
      expect(ids).toHaveLength(c.selection?.length ?? 0);
    }
  });

  it('rejects a bad file', () => {
    expect(() => validateDmnCases({ ...dmnJson, cases: [{ ...cases[0], base: 'nope' }] })).toThrow(/unknown base/);
    expect(() => validateDmnCases({ ...dmnJson, cases: [cases[0], cases[0]] })).toThrow(/duplicate/);
    expect(() => validateDmnCases({ ...dmnJson, cases: [{ ...cases[0], expect: { kind: 'applied', cells: ['('] } }] })).toThrow();
  });
});

describe('scoreDmn', () => {
  it('passes a change that meets every expectation', () => {
    const row = scoreDmn(addRule, view());
    expect(row.problems).toEqual([]);
    expect(row.pass).toBe(true);
    expect(row.firstValid).toBe(true);
  });

  it('names what is missing: a lost rule, a missing tier, too few rows', () => {
    const row = scoreDmn(addRule, view({ after: table([[['"gold"'], ['0.1']], [['-'], ['0']]]) }));
    expect(row.pass).toBe(false);
    expect(row.problems.join(' | ')).toMatch(/2 rules, wanted at least 4/);
    expect(row.problems.join(' | ')).toMatch(/no cell matches \/platinum\//);
    expect(row.problems.join(' | ')).toMatch(/lost \/silver\//);
  });

  it('counts a FEEL syntax error in the file and a correction apart from the first reply', () => {
    const issue = { severity: 'error' as const, code: 'feel-syntax', ids: [], text: 'x' };
    const row = scoreDmn(addRule, view({ issues: [issue], correction: true, correctionFeel: true }));
    expect(row.feelErrors).toBe(1);
    expect(row.feelFirst).toBe(false);
    expect(row.firstValid).toBe(false);
    expect(row.opsFirst).toBe(true);
    expect(row.pass).toBe(false);
  });

  it('treats a retry or an apply failure as an invalid first reply', () => {
    expect(scoreDmn(addRule, view({ schemaRetry: true })).opsFirst).toBe(false);
    expect(scoreDmn(addRule, view({ correction: true, correctionApply: true })).opsFirst).toBe(false);
  });

  it('accepts a question back where one is wanted, and samples only when the summary says so', () => {
    const noValues = cases.find((c) => c.id === 'gen-en-no-values') as DmnCase;
    expect(scoreDmn(noValues, view({ kind: 'clarify', after: null, summary: 'Which fee per day?' })).pass).toBe(true);
    expect(scoreDmn(noValues, view({ summary: 'Added a late fee table.' })).pass).toBe(false);
    expect(scoreDmn(noValues, view({ summary: 'Added a late fee table with sample values.' })).pass).toBe(true);
  });

  it('scores output values on a ranking table, and whether the first reply had them', () => {
    const ranking = cases.find((c) => c.id === 'edit-en-ranking-c8') as DmnCase;
    const ranked = (hitPolicy: string, values?: string[]): DmnProjection => {
      const after = table([[['< 1'], ['"high"']], [['< 2'], ['"medium"']], [['-'], ['"low"']]], hitPolicy);
      after.decisions[0].name = 'Risk';
      if (values) after.decisions[0].table!.outputs[0].values = values;
      return after;
    };
    const good = scoreDmn(ranking, view({ after: ranked('PRIORITY', ['"high"', '"medium"', '"low"']) }));
    expect(good.pass).toBe(true);
    expect(good.valuesFirst).toBe(true);
    const corrected = scoreDmn(ranking, view({ after: ranked('PRIORITY', ['"high"']), correction: true, correctionRanking: true }));
    expect(corrected.pass).toBe(true);
    expect(corrected.valuesFirst).toBe(false);
    expect(scoreDmn(ranking, view({ after: ranked('PRIORITY') })).problems.join(' | ')).toMatch(/no output lists its values/);
    expect(scoreDmn(ranking, view({ after: ranked('FIRST', ['"high"']) })).problems.join(' | ')).toMatch(/wanted PRIORITY or OUTPUT ORDER/);
    expect(scoreDmn(addRule, view()).valuesFirst).toBeNull();
  });

  it('checks a cell of a row and the hit policy', () => {
    const selected = cases.find((c) => c.id === 'edit-en-selected-row') as DmnCase;
    const good = table([[['"gold"'], ['0.1']], [['"silver"'], ['0.08']], [['-'], ['0']]]);
    expect(scoreDmn(selected, view({ after: good, summary: 'Row 2 now gives 8%.' })).pass).toBe(true);
    const wrong = table([[['"gold"'], ['0.1']], [['"silver"'], ['0.05']], [['-'], ['0']]]);
    expect(scoreDmn(selected, view({ after: wrong, summary: 'Done.' })).problems.join(' ')).toMatch(/row 2 has no cell/);
    const policy = cases.find((c) => c.id === 'edit-id-hit-policy') as DmnCase;
    expect(scoreDmn(policy, view({ after: table([[['"gold"'], ['0.1']], [['"silver"'], ['0.05']], [['-'], ['0']]], 'FIRST'), summary: 'Sudah diubah.' })).problems.join(' ')).toMatch(/hit policy FIRST, wanted COLLECT/);
  });

  it('reads the language of a summary', () => {
    expect(textLanguage('Menambahkan aturan untuk skor dan keputusan')).toBe('id');
    expect(textLanguage('Added the rule for the table')).toBe('en');
  });
});

describe('scoreChain', () => {
  const chain = chains[0]!;
  const view = {
    routed: 'both',
    steps: ['Discount'],
    tasks: ['Discount'],
    decisions: [{ name: 'Discount', cells: ['< 100', '[100..500]', '> 500'] }],
    calls: 4,
    ms: 1,
  };

  it('passes when the router names the decision, the diagram has the task and the file has the table', () => {
    expect(scoreChain(chain, view)).toMatchObject({ pass: true, routedBoth: true, linked: 1 });
  });

  it('fails with the reason when the router says bpmn, the task is missing or the table is', () => {
    expect(scoreChain(chain, { ...view, routed: 'bpmn', steps: [] }).problems.join(' ')).toMatch(/router chose bpmn/);
    expect(scoreChain(chain, { ...view, tasks: ['Review'] }).problems.join(' ')).toMatch(/no Business Rule Task named "Discount"/);
    expect(scoreChain(chain, { ...view, decisions: null, second: 'clarify' }).problems.join(' ')).toMatch(/second call: clarify/);
  });
});

describe('routingSummary', () => {
  const row = (over: Partial<RouteRow>): RouteRow => ({ id: 'x', gate: true, hit: true, expected: 'dmn', got: 'dmn', named: 0, pass: true, ...over });

  it('gives gate precision and recall, router precision and recall, and the calls an open gate wasted', () => {
    const s = routingSummary([
      row({}),
      row({ id: 'miss', hit: false, got: null, pass: null }),
      row({ id: 'plain-open', gate: false, expected: 'bpmn', got: 'bpmn' }),
      row({ id: 'plain-wrong', gate: false, expected: 'bpmn', got: 'dmn', pass: false }),
      row({ id: 'plain-closed', gate: false, hit: false, expected: 'bpmn', got: null, pass: null }),
    ]);
    expect(s.gate).toMatchObject({ tp: 1, fn: 1, fp: 2, tn: 1 });
    expect(s.router).toMatchObject({ calls: 3, wasted: 2, plainSentToDmn: 1 });
    expect(s.router.precision).toBeCloseTo(0.5);
    expect(s.router.recall).toBeCloseTo(1);
  });

  it('reads the shipped corpus through the gate: every wanted prompt is in the set', () => {
    const wanted = routingJson.cases.filter((c) => c.gate);
    expect(wanted.length).toBeGreaterThanOrEqual(15);
    expect(routingJson.cases.some((c) => !c.gate && c.kind === 'bpmn' && /\b(if|jika|kalau)\b/i.test(c.prompt))).toBe(true);
  });
});
