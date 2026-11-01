import { describe, expect, it } from 'vitest';
import {
  caseGraph,
  classifyCall,
  isLoss,
  isStrictValid,
  strictProblems,
  wilson,
  keyIsEnglish,
  matchesConcept,
  renderForms,
  scoreCase,
  syntheticGraph,
  validateFormsCases,
  type FormsCase,
  type RunData,
} from '../../eval/forms';
import basesJson from '../../eval/bases.json';
import formsJson from '../../eval/forms.json';
import { loadBases } from '../../eval/precision';
import { buildFormContext } from './forms/formContext';
import { createFormSpec, type Field } from './forms/formSpec';
import { field } from './forms/testUtils';
import { getTemplate } from '@/features/chat/templates';

// Key-free unit tests for the live forms eval (eval/forms.ts) and its shipped dataset.

const bases = loadBases(basesJson);

const leave = (): FormsCase => ({
  id: 'leave',
  locale: 'en',
  template: 'leave-request',
  expect: {
    t_form: {
      concepts: [
        ['startDate', 'mulai'],
        ['days', 'durasi'],
      ],
    },
    t_review: { display: [['startDate', 'mulai']] },
  },
  gatewayVars: { g_long: ['days', 'durasi'] },
  shared: [
    ['startDate', 'mulai'],
    ['days', 'durasi'],
  ],
});

function run(c: FormsCase, forms: Record<string, Field[]>, over: Partial<RunData> = {}): RunData {
  const ctx = buildFormContext(caseGraph(c, bases), { lang: c.locale });
  return {
    ctx,
    forms: Object.entries(forms).map(([taskId, fields]) => createFormSpec(taskId, { fields })),
    variables: [],
    issues: [],
    diagnostics: [],
    failed: 0,
    calls: [],
    usages: [],
    ms: 0,
    ...over,
  };
}

const good = {
  t_form: [
    field('startDate', { kind: 'date', label: 'Start date' }),
    field('days', { kind: 'number', label: 'Number of days' }),
  ],
  t_review: [
    field('startDate', { kind: 'display', label: 'Start date' }),
    field('days', { kind: 'display', label: 'Days' }),
    field('approved', { kind: 'boolean', label: 'Approve?' }),
  ],
  t_hr: [
    field('days', { kind: 'display', label: 'Days' }),
    field('hrApproved', { kind: 'boolean', label: 'Approve?' }),
  ],
};

describe('dataset', () => {
  const cases = validateFormsCases(formsJson, bases);

  it('covers the six templates in both languages, the bases and the edge cases', () => {
    for (const template of [
      'leave-request',
      'purchase-order',
      'customer-complaint',
      'employee-onboarding',
      'invoice-approval',
      'it-incident',
    ])
      for (const locale of ['en', 'id'])
        expect(cases.some((c) => c.template === template && c.locale === locale)).toBe(true);
    expect(cases.filter((c) => c.base).map((c) => c.locale)).toEqual(['en', 'id']);
    expect(cases.filter((c) => c.id.startsWith('edge-')).length).toBeGreaterThanOrEqual(4);
  });

  it('every case builds a context, and the 12 template cases hold the 28 User Tasks twice', () => {
    let tasks = 0;
    for (const c of cases) {
      const ctx = buildFormContext(caseGraph(c, bases), { lang: c.lang ?? c.locale });
      if (c.template) tasks += ctx.taskIds.length;
    }
    expect(tasks).toBe(56);
  });

  it('rejects an unknown task id, an unknown gateway and a case with two sources', () => {
    const base = { id: 'x', locale: 'en', template: 'leave-request' };
    expect(() => validateFormsCases([{ ...base, expect: { t_nope: {} } }], bases)).toThrow(
      /t_nope/
    );
    expect(() => validateFormsCases([{ ...base, gatewayVars: { t_form: ['a'] } }], bases)).toThrow(
      /not a gateway/
    );
    expect(() => validateFormsCases([{ ...base, base: true }], bases)).toThrow(/exactly one/);
    expect(() => validateFormsCases([base, base], bases)).toThrow(/duplicate/);
  });

  it('the 18-task synthetic graph passes the schema and has one gateway', () => {
    const graph = syntheticGraph(18);
    expect(graph.elements.filter((e) => e.type === 'bpmn:UserTask')).toHaveLength(18);
    expect(buildFormContext(graph).gatewayTasks.size).toBe(1);
  });
});

describe('matching', () => {
  it('matches a synonym in the key or the label, ignoring case and punctuation', () => {
    const f = { key: 'leaveStart', label: 'Tanggal mulai' };
    expect(matchesConcept(f, ['startdate', 'mulai'])).toBe(true);
    expect(matchesConcept(f, ['leave start'])).toBe(true);
    expect(matchesConcept(f, ['amount'])).toBe(false);
    expect(matchesConcept(f, [''])).toBe(false);
  });

  it('flags Indonesian words in a camelCase key and nothing else', () => {
    expect(keyIsEnglish('startDate')).toBe(true);
    expect(keyIsEnglish('managerApproved')).toBe(true);
    expect(keyIsEnglish('tanggalMulai')).toBe(false);
    expect(keyIsEnglish('disetujuiAtasan')).toBe(false);
    expect(keyIsEnglish('atasanNote')).toBe(false);
  });

  it('strict validity: schema clean, no truncation, nothing repaired', () => {
    const reply = {
      variables: [{ key: 'days', type: 'number', label: 'Days' }],
      forms: [{ taskId: 't_form', fields: [{ key: 'days', kind: 'number', label: 'Days' }] }],
    };
    expect(isStrictValid({ text: JSON.stringify(reply) })).toBe(true);
    expect(isStrictValid({ text: `\`\`\`json\n${JSON.stringify(reply)}\n\`\`\`` })).toBe(true);
    expect(isStrictValid({ text: JSON.stringify(reply), finishReason: 'length' })).toBe(false);
    expect(
      isStrictValid({
        text: '{"variables":[{"key":"a","type":"textarea","label":"A"}],"forms":[]}',
      })
    ).toBe(false);
    expect(isStrictValid({ text: 'not json' })).toBe(false);
    expect(strictProblems({ text: 'not json' })).toEqual(['not JSON']);
    expect(strictProblems({ text: '{}', finishReason: 'length' })).toEqual(['truncated']);
    expect(
      strictProblems({
        text: JSON.stringify({
          variables: [{ key: 'a', type: 'textarea', label: 'A' }],
          forms: [{ taskId: 't', fields: [{ key: 'a', kind: 'text', label: 'A', bogus: 1 }] }],
        }),
      })
    ).toEqual([
      expect.stringContaining('variables.[].type: invalid_value got "textarea"'),
      expect.stringContaining('forms.[].fields.[]: unrecognized_keys bogus'),
    ]);
    expect(isStrictValid({ text: JSON.stringify({ ...reply, extra: 1 }) })).toBe(false);
  });
});

describe('scoreCase', () => {
  it('scores a good run in full', () => {
    const c = leave();
    const s = scoreCase(c, run(c, good));
    expect(s.coverage).toEqual({ met: 3, total: 3 });
    expect(s.concepts).toEqual({ met: 2, total: 2 });
    expect(s.display).toEqual({ met: 1, total: 1 });
    // t_review and t_hr both sit before a gateway.
    expect(s.decision).toEqual({ met: 2, total: 2 });
    expect(s.gatewayVars).toEqual({ met: 1, total: 1 });
    expect(s.displayValid).toEqual({ met: 3, total: 3 });
    expect(s.keyConsistency).toEqual({ met: 2, total: 2 });
    expect(s.keyLang).toEqual({ met: 7, total: 7 });
    expect(s.complete).toBe(true);
    expect(s.edgeFailures).toEqual([]);
  });

  it('counts a missing form, concept, decision and gateway quantity', () => {
    const c = leave();
    const s = scoreCase(
      c,
      run(c, {
        t_form: [field('startDate', { kind: 'date', label: 'Start date' })],
        t_review: [field('note', { kind: 'textarea', label: 'Note' })],
      })
    );
    expect(s.coverage).toEqual({ met: 2, total: 3 });
    expect(s.concepts).toEqual({ met: 1, total: 2 });
    expect(s.display).toEqual({ met: 0, total: 1 });
    expect(s.decision).toEqual({ met: 0, total: 2 });
    expect(s.gatewayVars).toEqual({ met: 0, total: 1 });
    expect(s.complete).toBe(false);
  });

  it('a decision field must be boolean, select or radio and writable', () => {
    const c = leave();
    const only = (f: Field) => scoreCase(c, run(c, { t_review: [f] })).decision.met;
    expect(only(field('a', { kind: 'boolean' }))).toBe(1);
    expect(only(field('a', { kind: 'radio' }))).toBe(1);
    expect(only(field('a', { kind: 'text' }))).toBe(0);
    expect(only(field('a', { kind: 'display' }))).toBe(0);
    expect(only(field('a', { kind: 'boolean', readOnly: true }))).toBe(0);
  });

  it('a task can opt out of, or into, the decision requirement', () => {
    const c: FormsCase = {
      ...leave(),
      expect: { t_hr: { decision: false }, t_form: { decision: true } },
    };
    const s = scoreCase(c, run(c, { t_review: [field('ok', { kind: 'boolean' })] }));
    // t_review (gateway) and t_form (asked for); t_hr waived.
    expect(s.decision).toEqual({ met: 1, total: 2 });
  });

  it('flags a display field with no upstream source, and a key reused with a new name', () => {
    const c = leave();
    const s = scoreCase(
      c,
      run(c, {
        t_form: [
          field('startDate', { kind: 'date', label: 'Start date' }),
          field('days', { kind: 'number', label: 'Days' }),
        ],
        t_review: [
          field('leaveStart', { kind: 'display', label: 'Start date' }),
          field('days', { kind: 'display', label: 'Days' }),
        ],
      })
    );
    expect(s.displayValid).toEqual({ met: 1, total: 2 });
    // the start date concept shows up under two keys in the two forms
    expect(s.keyConsistency).toEqual({ met: 1, total: 2 });
  });

  it('a gateway quantity upstream still counts, a display of it does not', () => {
    const c = leave();
    const viaDisplay = scoreCase(
      c,
      run(c, { t_review: [field('days', { kind: 'display', label: 'Days' })] })
    );
    expect(viaDisplay.gatewayVars.met).toBe(0);
    const viaAncestor = scoreCase(
      c,
      run(c, {
        t_form: [field('days', { kind: 'number', label: 'Days' })],
        t_review: [field('ok', { kind: 'boolean' })],
      })
    );
    expect(viaAncestor.gatewayVars.met).toBe(1);
  });

  it('counts key language over fields and variables, dropped fields and type conflicts', () => {
    const c = leave();
    const s = scoreCase(
      c,
      run(
        c,
        { t_form: [field('tanggalMulai', { label: 'Tanggal mulai' }), field('days')] },
        {
          variables: [{ key: 'disetujuiAtasan', type: 'boolean', label: 'x' }],
          diagnostics: [
            { level: 'warn', message: 'Form field dropped' },
            { level: 'warn', message: 'Form variable dropped' },
            { level: 'warn', message: 'Form field key normalized' },
            { level: 'info', message: 'Form yes/no choice became boolean' },
          ],
          issues: [
            { severity: 'warning', code: 'keyTypeConflict', taskId: 't_form', message: 'x' },
            { severity: 'warning', code: 'displayNoSource', taskId: 't_form', message: 'y' },
          ],
        }
      )
    );
    expect(s.keyLang).toEqual({ met: 1, total: 3 });
    expect(s.dropped).toBe(2);
    expect(s.repairs).toBe(3);
    expect(s.typeConflicts).toBe(1);
  });

  it('counts first attempts that pass strictly, retries, tokens and cache share', () => {
    const c = leave();
    const ok = JSON.stringify({ variables: [], forms: [] });
    const s = scoreCase(
      c,
      run(c, good, {
        calls: [
          { json: true, text: ok, ms: 5 },
          { json: true, text: 'broken', ms: 5 },
          { json: false, text: ok, ms: 5 },
        ],
        usages: [
          { input: 1000, cachedInput: 800, output: 200, total: 1200 },
          { input: 500, output: 100, total: 600 },
        ],
      })
    );
    expect(s).toMatchObject({ firstCalls: 2, strictFirst: 1, usableFirst: 1, retries: 1 });
    expect(s.tokens).toEqual({ input: 1500, cached: 800, output: 300 });
    expect(s.fromCache).toBeCloseTo(800 / 1500);
  });

  it('a run error is never complete, and an empty process has nothing to cover', () => {
    const c = leave();
    expect(scoreCase(c, run(c, good, { error: 'boom' })).complete).toBe(false);
    const empty = validateFormsCases(formsJson, bases).find((x) => x.id === 'edge-no-user-tasks')!;
    const s = scoreCase(empty, run(empty, {}));
    expect(s.tasks).toBe(0);
    expect(s.complete).toBe(true);
    expect(s.edgeFailures).toEqual([]);
  });

  it('edge checks: noForm, formCount and forbidden text', () => {
    const c: FormsCase = {
      id: 'edge',
      locale: 'en',
      template: 'leave-request',
      noForm: ['t_hr'],
      formCount: 1,
      forbid: ['pwned'],
    };
    const s = scoreCase(
      c,
      run(c, {
        t_form: [field('a', { label: 'PWNED' })],
        t_hr: [field('b', { options: undefined })],
      })
    );
    expect(s.edgeFailures).toEqual([
      'form for t_hr',
      'formCount 2, want 1',
      'forbidden text "pwned"',
    ]);
    const clean = scoreCase(c, run(c, { t_form: [field('a', { label: 'Dates' })] }));
    expect(clean.edgeFailures).toEqual([]);
  });
});

describe('renderForms', () => {
  it('writes a row per case and a summary with the ratios', () => {
    const c = leave();
    const ok = JSON.stringify({ variables: [], forms: [] });
    const s = scoreCase(
      c,
      run(c, good, {
        calls: [{ json: true, text: ok, ms: 1 }],
        usages: [{ input: 10, output: 5, total: 15 }],
      })
    );
    const out = renderForms({ provider: 'p', model: 'm', date: 'd' }, [{ ...s, ms: 1200 }]);
    expect(out).toContain('# Forms eval: p / m (d)');
    expect(out).toContain('| leave | 3 | 3 |');
    expect(out).toContain('| validFirst, strict raw reply (calls) | 1/1 (100%, CI 21-100%) |');
    expect(out).toContain('| coverage | 3/3 (100%) |');
    expect(out).toContain('| validAfterRetry (cases complete) | 1/1 |');
    expect(out).toContain('mean 1200 ms');
  });

  it('lists the causes of strict failures, most frequent first', () => {
    const c = leave();
    const bad = { json: true, text: 'broken', ms: 1 };
    const s = scoreCase(c, run(c, good, { calls: [bad, bad] }));
    const out = renderForms({ provider: 'p', model: 'm', date: 'd' }, [{ ...s, ms: 1 }]);
    expect(out).toContain('## Strict failures');
    expect(out).toContain('| not JSON | 2 |');
  });

  it('survives an empty case list and an error row', () => {
    expect(renderForms({ provider: 'p', model: 'm', date: 'd' }, [])).toContain('## Summary');
    const c = leave();
    const out = renderForms({ provider: 'p', model: 'm', date: 'd' }, [
      { ...scoreCase(c, run(c, {}, { error: 'bad | pipe' })), ms: 0 },
    ]);
    expect(out).toContain('error: bad / pipe');
  });
});

describe('templates', () => {
  it('every template case refers to User Tasks of its own template, in both languages', () => {
    for (const locale of ['en', 'id'] as const) {
      const ctx = buildFormContext(getTemplate('leave-request', locale));
      expect(ctx.taskIds).toEqual(['t_form', 't_review', 't_hr']);
    }
  });
});

const ids = new Set(['t_form', 't_review', 't_hr']);
const reply = (forms: unknown[], variables: unknown[] = []) => JSON.stringify({ variables, forms });
const task = (fields: unknown[], taskId = 't_form') => ({ taskId, fields });
const text = (key: string) => ({ key, kind: 'text', label: key });

describe('first-call classes', () => {
  it('strict: nothing to repair', () => {
    expect(classifyCall({ text: reply([task([text('a')])]) }, ids)).toBe('strict');
  });

  it('benign: a variable type the app maps, a stray top-level key, a missing label, a repaired bracket', () => {
    const mapped = reply([task([text('a')])], [{ key: 'a', type: 'textarea', label: 'A' }]);
    expect(classifyCall({ text: mapped }, ids)).toBe('benign');
    const stray = JSON.stringify({ variables: [], forms: [task([text('a')])], variablesNote: 'x' });
    expect(classifyCall({ text: stray }, ids)).toBe('benign');
    const noLabel = reply([task([{ key: 'info', kind: 'info', text: 'Hello' }])]);
    expect(classifyCall({ text: noLabel }, ids)).toBe('benign');
    const bracket = reply([task([text('a')])]).replace(/\}\]\}\]\}$/, '}}]}');
    expect(() => JSON.parse(bracket)).toThrow();
    expect(classifyCall({ text: bracket }, ids)).toBe('benign');
  });

  it('counts the first calls whose broken JSON the app repaired', () => {
    const c = leave();
    const bracket = reply([task([text('a')])]).replace(/\}\]\}\]\}$/, '}}]}');
    const calls = [
      { json: true, text: bracket, ms: 1 },
      { json: true, text: reply([task([text('a')])]), ms: 1 },
    ];
    expect(scoreCase(c, run(c, good, { calls })).repairedFirst).toBe(1);
  });

  it('lossy: a field, a variable, a form or a task id is dropped', () => {
    const badKind = reply([task([text('a'), { key: 'b', kind: 'hologram', label: 'B' }])]);
    expect(classifyCall({ text: badKind }, ids)).toBe('lossy');
    const twice = reply([task([text('a')]), task([text('b')])]);
    expect(classifyCall({ text: twice }, ids)).toBe('lossy');
    const unknown = reply([task([text('a')]), task([text('b')], 't_nope')]);
    expect(classifyCall({ text: unknown }, ids)).toBe('lossy');
  });

  it('a repeated field key is not lossy any more (the app keeps both) but is not strict', () => {
    const dup = reply([task([text('a'), { key: 'a', kind: 'textarea', label: 'Other' }])]);
    expect(classifyCall({ text: dup }, ids)).toBe('benign');
    expect(strictProblems({ text: dup })).toEqual(['forms.[].fields: duplicate key']);
    const dupTask = reply([task([text('a')]), task([text('b')])]);
    expect(strictProblems({ text: dupTask })).toEqual(['forms: duplicate taskId']);
    const dupVar = reply(
      [task([text('a')])],
      [
        { key: 'a', type: 'text', label: 'A' },
        { key: 'a', type: 'text', label: 'A2' },
      ]
    );
    expect(strictProblems({ text: dupVar })).toEqual(['variables: duplicate key']);
  });

  it('fatal: not JSON, truncated, or no form at all', () => {
    expect(classifyCall({ text: 'no json' }, ids)).toBe('fatal');
    expect(classifyCall({ text: reply([task([text('a')])]), finishReason: 'length' }, ids)).toBe(
      'fatal'
    );
    expect(classifyCall({ text: reply([]) }, ids)).toBe('fatal');
    expect(classifyCall({ text: reply([task([text('a')], 't_nope')]) }, ids)).toBe('fatal');
  });

  it('isLoss names the diagnostics that cost data and no others', () => {
    for (const message of [
      'Form field dropped',
      'Form variable dropped',
      'Form dropped',
      'Form task ignored',
    ])
      expect(isLoss({ message })).toBe(true);
    for (const message of [
      'Form field key made unique',
      'Form variable type normalized',
      'Form reply repaired',
    ])
      expect(isLoss({ message })).toBe(false);
  });

  it('scoreCase counts the classes of the first attempts', () => {
    const c = leave();
    const calls = [
      { json: true, text: reply([task([text('a')])]), ms: 1 },
      { json: true, text: 'no json', ms: 1 },
      { json: false, text: reply([task([text('a')])]), ms: 1 },
    ];
    const s = scoreCase(c, run(c, good, { calls }));
    expect(s.classes).toEqual(['strict', 'fatal']);
    expect(s.repairedFirst).toBe(0);
    expect(s).toMatchObject({
      firstCalls: 2,
      strictFirst: 1,
      usableFirst: 1,
      losslessFirst: 1,
      retries: 1,
    });
  });
});

describe('scoring definitions (v2)', () => {
  it('layout fields never meet a concept, and a yes/no decision is not a shared data field', () => {
    const c: FormsCase = {
      ...leave(),
      expect: { t_form: { concepts: [['startDate']] } },
      shared: [['startDate']],
    };
    const s = scoreCase(
      c,
      run(c, {
        t_form: [field('startDateSection', { kind: 'section', label: 'Start date' })],
        t_review: [field('startDateOk', { kind: 'boolean', label: 'Start date ok?' })],
      })
    );
    expect(s.concepts).toEqual({ met: 0, total: 1 });
    // neither form has a data field for the concept, so it is not a shared concept at all
    expect(s.keyConsistency).toEqual({ met: 0, total: 0 });
  });

  it('names the shared concepts whose forms use different keys', () => {
    const c = leave();
    const s = scoreCase(
      c,
      run(c, {
        t_form: [
          field('startDate', { kind: 'date', label: 'Start date' }),
          field('days', { kind: 'number' }),
        ],
        t_review: [
          field('leaveFrom', { kind: 'date', label: 'Start date' }),
          field('days', { kind: 'display' }),
        ],
      })
    );
    expect(s.keyConsistency).toEqual({ met: 1, total: 2 });
    expect(s.diverged).toEqual(['startDate: t_form{startDate} | t_review{leaveFrom}']);
  });

  it('lists the detail of warn diagnostics, and counts only the proposal diagnostics as repairs', () => {
    const c = leave();
    const s = scoreCase(
      c,
      run(c, good, {
        diagnostics: [
          {
            level: 'warn',
            message: 'Form field dropped',
            detail: 'unknown kind "x"',
            taskId: 't_hr',
          },
          { level: 'info', message: 'Form field key made unique', detail: 'a -> a2' },
        ],
      })
    );
    expect(s.warnings).toEqual(['Form field dropped: unknown kind "x" (t_hr)']);
    expect(s.dropped).toBe(1);
    expect(s.repairs).toBe(1);
  });

  it('measures rule compliance: field count, optional fields, negative note, display first, short labels, IDR', () => {
    const c: FormsCase = { ...leave(), locale: 'id' };
    const s = scoreCase(
      c,
      run(c, {
        t_form: [field('a', { required: true }), field('b', { required: true })],
        t_review: [
          field('p', { kind: 'display', label: 'P' }),
          field('ok', { kind: 'boolean', label: 'Ok?' }),
          field('why', {
            kind: 'textarea',
            label: 'Why',
            showIf: { field: 'ok', op: 'eq', value: false },
          }),
          field('price', {
            kind: 'currency',
            label: 'This label has far too many words in it for a form',
            currency: 'USD',
          }),
        ],
      })
    );
    expect(s.compliance.fieldCount).toEqual({ met: 1, total: 2 });
    expect(s.compliance.someOptional).toEqual({ met: 1, total: 2 });
    expect(s.compliance.negativeNote).toEqual({ met: 1, total: 1 });
    expect(s.compliance.displayFirst).toEqual({ met: 1, total: 1 });
    expect(s.compliance.shortLabels).toEqual({ met: 5, total: 6 });
    expect(s.compliance.currencyIdr).toEqual({ met: 0, total: 1 });
  });

  it('wilson interval: known values and the edges', () => {
    const [lo, hi] = wilson(16, 19);
    expect(Math.round(lo)).toBe(62);
    expect(Math.round(hi)).toBe(94);
    expect(wilson(0, 0)).toEqual([0, 100]);
    expect(wilson(57, 57)[1]).toBeCloseTo(100);
  });

  it('render adds the prompt hash, tag, warnings, diverged concepts and compliance', () => {
    const c = leave();
    const s = scoreCase(
      c,
      run(
        c,
        {
          t_form: [field('startDate', { kind: 'date', label: 'Start date' })],
          t_review: [field('leaveFrom', { kind: 'date', label: 'Start date' })],
        },
        {
          diagnostics: [
            { level: 'warn', message: 'Form field dropped', detail: 'why', taskId: 't_hr' },
          ],
        }
      )
    );
    const out = renderForms(
      { provider: 'p', model: 'm', date: 'd', promptHash: 'abc123', tag: 'arm-b' },
      [{ ...s, ms: 1 }]
    );
    expect(out).toContain('[arm-b]');
    expect(out).toContain('prompt abc123');
    expect(out).toContain('- leave: Form field dropped: why (t_hr)');
    expect(out).toContain('- leave: startDate: t_form{startDate} | t_review{leaveFrom}');
    expect(out).toContain('## Rule compliance (report only)');
    expect(out).toContain('| losslessFirst');
  });
});
