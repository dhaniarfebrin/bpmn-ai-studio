import { describe, expect, it } from 'vitest';
import { validateForm, validateForms } from './formValidate';
import type { Field, FormSpec } from './formSpec';
import { field, form } from './testUtils';

const codes = (spec: FormSpec) => validateForm(spec).map((i) => i.code);
const opts = [
  { value: 'a', label: 'A' },
  { value: 'b', label: 'B' },
];

describe('validateForm', () => {
  it('passes a clean form', () => {
    expect(validateForm(form([field('a'), field('b', { kind: 'select', options: opts })]))).toEqual(
      []
    );
  });

  it('flags duplicate and invalid keys', () => {
    const spec = form([
      field('a'),
      { ...field('a'), id: 'other' },
      { ...field('x'), key: 'Bad_Key' },
    ]);
    expect(codes(spec)).toEqual(expect.arrayContaining(['keyDuplicate', 'keyInvalid']));
  });

  it('flags an empty label except on divider and info', () => {
    expect(codes(form([field('a', { label: '' })]))).toContain('labelEmpty');
    expect(codes(form([field('a', { kind: 'divider', label: '' })]))).toEqual([]);
  });

  it('flags missing or duplicate options', () => {
    expect(codes(form([field('a', { kind: 'select' })]))).toContain('optionsMissing');
    expect(codes(form([field('a', { kind: 'radio', options: [opts[0], opts[0]] })]))).toContain(
      'optionDuplicate'
    );
  });

  it('flags inverted ranges but accepts equal bounds and zero', () => {
    expect(codes(form([field('a', { kind: 'number', rules: { min: 10, max: 5 } })]))).toContain(
      'rangeInvalid'
    );
    expect(codes(form([field('a', { rules: { minLength: 9, maxLength: 3 } })]))).toContain(
      'rangeInvalid'
    );
    expect(codes(form([field('a', { kind: 'number', rules: { min: 0, max: 0 } })]))).toEqual([]);
  });

  it('flags a bad regex as error and nested quantifiers as warning', () => {
    const bad = validateForm(form([field('a', { rules: { pattern: '([' } })]));
    expect(bad[0]).toMatchObject({ code: 'patternInvalid', severity: 'error' });
    const risky = validateForm(form([field('a', { rules: { pattern: '^(a+)+$' } })]));
    expect(risky[0]).toMatchObject({ code: 'patternRisky', severity: 'warning' });
    expect(codes(form([field('a', { rules: { pattern: '^[A-Z]{3}$' } })]))).toEqual([]);
  });

  it('flags inverted date bounds of the same sort only', () => {
    const f = (dateMin: string, dateMax: string) =>
      form([field('a', { kind: 'date', rules: { dateMin, dateMax } })]);
    expect(codes(f('today+10', 'today+2'))).toContain('dateRangeInvalid');
    expect(codes(f('2026-12-01', '2026-01-01'))).toContain('dateRangeInvalid');
    expect(codes(f('today', '2026-01-01'))).toEqual([]);
    expect(codes(f('today', 'today+5'))).toEqual([]);
  });

  it('warns about defaults that do not fit', () => {
    expect(
      codes(form([field('a', { kind: 'select', options: opts, defaultValue: 'z' })]))
    ).toContain('defaultMismatch');
    expect(
      codes(form([field('a', { kind: 'number', rules: { min: 1, max: 5 }, defaultValue: 9 })]))
    ).toContain('defaultMismatch');
    expect(
      codes(form([field('a', { kind: 'checklist', options: opts, defaultValue: ['a', 'q'] })]))
    ).toContain('defaultMismatch');
    expect(codes(form([field('a', { kind: 'select', options: opts, defaultValue: 'a' })]))).toEqual(
      []
    );
  });

  describe('conditions', () => {
    const base = [field('type', { kind: 'select', options: opts })];
    it('self reference is an error', () => {
      expect(codes(form([field('a', { showIf: { field: 'a', op: 'filled' } })]))).toContain(
        'condSelf'
      );
    });
    it('a missing reference is a warning (the field stays visible)', () => {
      const issue = validateForm(
        form([field('a', { showIf: { field: 'ghost', op: 'filled' } })])
      )[0];
      expect(issue).toMatchObject({ code: 'condRefMissing', severity: 'warning' });
    });
    it('flags a cycle', () => {
      const spec = form([
        field('a', { showIf: { field: 'b', op: 'filled' } }),
        field('b', { showIf: { field: 'a', op: 'filled' } }),
      ]);
      expect(codes(spec).filter((c) => c === 'condCycle')).toHaveLength(2);
    });
    it('warns when the compared value is not an option', () => {
      const spec = form([
        ...base,
        field('why', { showIf: { field: 'type', op: 'eq', value: 'zzz' } }),
      ]);
      expect(codes(spec)).toContain('condValueUnknown');
      expect(
        codes(form([...base, field('why', { showIf: { field: 'type', op: 'eq', value: 'a' } })]))
      ).toEqual([]);
    });
  });

  it('carries field id, key and task id for the UI', () => {
    const [issue] = validateForm(form([field('a', { label: '' })], 'task9'));
    expect(issue).toMatchObject({ fieldId: 'id_a', fieldKey: 'a', taskId: 'task9' });
  });
});

describe('validateForms (cross form)', () => {
  const t1 = form(
    [field('amount', { kind: 'number' }), field('approved', { kind: 'boolean' })],
    't1'
  );

  it('flags the same key with different types in two forms', () => {
    const t2 = form([field('amount', { kind: 'text' })], 't2');
    const issues = validateForms([t1, t2]).filter((i) => i.code === 'keyTypeConflict');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ taskId: 't2', fieldKey: 'amount' });
  });

  it('text and textarea, number and currency are the same type', () => {
    const a = form([field('note', { kind: 'text' }), field('total', { kind: 'number' })], 'a');
    const b = form(
      [field('note', { kind: 'textarea' }), field('total', { kind: 'currency' })],
      'b'
    );
    expect(validateForms([a, b])).toEqual([]);
  });

  it('compares with the variable dictionary', () => {
    const issues = validateForms([t1], {
      variables: [{ key: 'approved', type: 'text', label: 'Approved' }],
    });
    expect(issues.map((i) => i.code)).toEqual(['keyTypeConflict']);
    expect(
      validateForms([t1], { variables: [{ key: 'approved', type: 'boolean', label: 'A' }] })
    ).toEqual([]);
  });

  it('display needs an earlier form that collects the key', () => {
    const show = (key: string): Field => field(key, { kind: 'display' });
    const ok = form([show('amount')], 't2');
    expect(validateForms([t1, ok])).toEqual([]);
    const bad = form([show('nowhere')], 't2');
    expect(validateForms([t1, bad]).map((i) => i.code)).toEqual(['displayNoSource']);
    // Order matters: a display before its source is orphaned.
    expect(validateForms([ok, t1]).map((i) => i.code)).toEqual(['displayNoSource']);
  });

  it('display may chain through another display, and respects an explicit upstream map', () => {
    const t2 = form([field('amount', { kind: 'display' })], 't2');
    const t3 = form([field('amount', { kind: 'display' })], 't3');
    expect(validateForms([t1, t2, t3])).toEqual([]);
    expect(
      validateForms([t1, t2, t3], { upstream: { t3: ['t2'], t2: [] } }).map((i) => i.taskId)
    ).toEqual(['t2']);
  });

  it('a task before a gateway needs a decision field', () => {
    const gate = new Set(['t2']);
    const none = form(
      [field('note', { kind: 'textarea' }), field('shown', { kind: 'display' })],
      't2'
    );
    expect(validateForms([t1, none], { gatewayTasks: gate }).map((i) => i.code)).toContain(
      'gatewayNoDecision'
    );
    const yes = form([field('ok', { kind: 'boolean' })], 't2');
    expect(validateForms([t1, yes], { gatewayTasks: gate }).map((i) => i.code)).not.toContain(
      'gatewayNoDecision'
    );
    expect(validateForms([t1, none]).map((i) => i.code)).not.toContain('gatewayNoDecision');
  });

  it('includes the per-form issues', () => {
    expect(validateForms([form([field('a', { label: '' })])]).map((i) => i.code)).toEqual([
      'labelEmpty',
    ]);
  });
});
