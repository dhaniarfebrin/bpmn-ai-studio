import { describe, expect, it } from 'vitest';
import {
  condCycleKeys,
  dependentsOf,
  depsOf,
  hiddenFieldIds,
  isFilled,
  matches,
  visibleValues,
} from './formConditions';
import type { Cond } from './formSpec';
import { field } from './testUtils';

const c = (op: Cond['op'], value?: Cond['value'], f = 'x'): Cond => ({
  field: f,
  op,
  ...(value === undefined ? {} : { value }),
});

describe('matches', () => {
  it('eq compares strings, numbers and booleans', () => {
    expect(matches(c('eq', 'other'), { x: 'other' })).toBe(true);
    expect(matches(c('eq', 'other'), { x: 'annual' })).toBe(false);
    expect(matches(c('eq', 5), { x: '5' })).toBe(true);
    expect(matches(c('eq', 5), { x: 5 })).toBe(true);
    expect(matches(c('eq', false), { x: false })).toBe(true);
    expect(matches(c('eq', false), { x: true })).toBe(false);
    expect(matches(c('eq', true), { x: 'true' })).toBe(true);
  });

  it('eq on a missing or empty value is false, neq is true', () => {
    expect(matches(c('eq', 'a'), {})).toBe(false);
    expect(matches(c('eq', 'a'), { x: '' })).toBe(false);
    expect(matches(c('neq', 'a'), {})).toBe(true);
    expect(matches(c('neq', 'a'), { x: 'b' })).toBe(true);
    expect(matches(c('neq', 'a'), { x: 'a' })).toBe(false);
  });

  it('eq against a checklist means "includes"', () => {
    expect(matches(c('eq', 'b'), { x: ['a', 'b'] })).toBe(true);
    expect(matches(c('eq', 'c'), { x: ['a', 'b'] })).toBe(false);
  });

  it('in matches any of the list', () => {
    expect(matches(c('in', ['a', 'b']), { x: 'b' })).toBe(true);
    expect(matches(c('in', ['a', 'b']), { x: 'z' })).toBe(false);
    expect(matches(c('in', [1, 2]), { x: '2' })).toBe(true);
    expect(matches(c('in', ['a']), {})).toBe(false);
  });

  it('compares numbers, honoring zero', () => {
    expect(matches(c('gt', 5), { x: '6' })).toBe(true);
    expect(matches(c('gt', 5), { x: 5 })).toBe(false);
    expect(matches(c('gte', 5), { x: 5 })).toBe(true);
    expect(matches(c('lt', 0), { x: -1 })).toBe(true);
    expect(matches(c('lte', 0), { x: 0 })).toBe(true);
    expect(matches(c('gt', 0), { x: 0 })).toBe(false);
    expect(matches(c('lt', 10), { x: '' })).toBe(false);
    expect(matches(c('gt', 1), { x: 'abc' })).toBe(false);
  });

  it('compares ISO dates as text', () => {
    expect(matches(c('gt', '2026-01-01'), { x: '2026-02-01' })).toBe(true);
    expect(matches(c('lt', '2026-01-01'), { x: '2026-02-01' })).toBe(false);
  });

  it('filled and empty: false is an answer, blank is not', () => {
    expect(matches(c('filled'), { x: false })).toBe(true);
    expect(matches(c('filled'), { x: 0 })).toBe(true);
    expect(matches(c('filled'), { x: '  ' })).toBe(false);
    expect(matches(c('filled'), { x: [] })).toBe(false);
    expect(matches(c('empty'), { x: null })).toBe(true);
    expect(matches(c('empty'), { x: 'a' })).toBe(false);
    expect(isFilled(undefined)).toBe(false);
  });

  it('depsOf lists the field a condition reads', () => {
    expect(depsOf(c('eq', 'a', 'leaveType'))).toEqual(['leaveType']);
  });
});

describe('hiddenFieldIds / visibleValues', () => {
  const fields = [
    field('type', {
      kind: 'select',
      options: [
        { value: 'a', label: 'A' },
        { value: 'other', label: 'Other' },
      ],
    }),
    field('reason', { showIf: c('eq', 'other', 'type') }),
    field('detail', { showIf: c('filled', undefined, 'reason') }),
  ];

  it('hides a field until its condition holds', () => {
    expect([...hiddenFieldIds(fields, { type: 'a' })]).toEqual(['id_reason', 'id_detail']);
    expect([...hiddenFieldIds(fields, { type: 'other', reason: 'x' })]).toEqual([]);
  });

  it('resolves chains: a hidden field counts as unanswered', () => {
    const hidden = hiddenFieldIds(fields, { type: 'a', reason: 'stale', detail: 'x' });
    expect(hidden.has('id_reason')).toBe(true);
    expect(hidden.has('id_detail')).toBe(true);
  });

  it('drops the value of hidden fields', () => {
    expect(visibleValues(fields, { type: 'a', reason: 'stale', detail: 'd' })).toEqual({
      type: 'a',
    });
    expect(visibleValues(fields, { type: 'other', reason: 'r' })).toEqual({
      type: 'other',
      reason: 'r',
    });
  });

  it('keeps a field visible when its condition is broken or points at itself', () => {
    const broken = [
      field('a', { showIf: c('eq', 'x', 'ghost') }),
      field('b', { showIf: c('eq', 'x', 'b') }),
    ];
    expect(hiddenFieldIds(broken, {}).size).toBe(0);
  });

  it('terminates on a cycle', () => {
    const loop = [
      field('a', { showIf: c('filled', undefined, 'b') }),
      field('b', { showIf: c('filled', undefined, 'a') }),
    ];
    expect(() => hiddenFieldIds(loop, {})).not.toThrow();
  });

  it('a neq on a hidden source is evaluated against "unanswered"', () => {
    const f = [
      field('a', { showIf: c('eq', 'go', 'z') }),
      field('b', { showIf: c('neq', 'x', 'a') }),
      field('z'),
    ];
    expect(hiddenFieldIds(f, { z: 'no', a: 'x' }).has('id_b')).toBe(false);
  });
});

describe('dependentsOf / condCycleKeys', () => {
  it('finds dependents', () => {
    const f = [
      field('a'),
      field('b', { showIf: c('eq', 1, 'a') }),
      field('c', { showIf: c('eq', 1, 'a') }),
      field('d'),
    ];
    expect(dependentsOf(f, 'a').map((x) => x.key)).toEqual(['b', 'c']);
    expect(dependentsOf(f, 'd')).toEqual([]);
  });

  it('reports keys on a cycle only', () => {
    const f = [
      field('a', { showIf: c('filled', undefined, 'b') }),
      field('b', { showIf: c('filled', undefined, 'c') }),
      field('c', { showIf: c('filled', undefined, 'a') }),
      field('d', { showIf: c('filled', undefined, 'a') }),
      field('e'),
    ];
    expect(condCycleKeys(f).sort()).toEqual(['a', 'b', 'c']);
    expect(
      condCycleKeys([field('a'), field('b', { showIf: c('filled', undefined, 'a') })])
    ).toEqual([]);
  });
});
