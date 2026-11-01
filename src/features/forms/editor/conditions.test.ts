import { describe, expect, it } from 'vitest';
import { CondSchema } from '@/lib/forms/formSpec';
import { field } from '@/lib/forms/testUtils';
import { buildCond, condTypeOf, conditionSources, defaultCondValue, opsFor } from './conditions';

const choice = field('type', {
  kind: 'select',
  options: [
    { value: 'annual', label: 'Annual' },
    { value: 'other', label: 'Other' },
  ],
});

describe('condition helpers', () => {
  it('maps each kind to the type of value it holds and the operators that make sense', () => {
    expect(condTypeOf(field('a', { kind: 'currency' }))).toBe('number');
    expect(condTypeOf(field('a', { kind: 'radio' }))).toBe('choice');
    expect(condTypeOf(field('a', { kind: 'textarea' }))).toBe('text');
    expect(opsFor(field('a', { kind: 'boolean' }))).toEqual(['eq', 'filled', 'empty']);
    expect(opsFor(choice)).toContain('in');
    expect(opsFor(field('n', { kind: 'number' }))).toContain('gte');
  });

  it('offers every field with a value except the field itself, no headings or notes', () => {
    const self = field('reason');
    const all = [
      field('a'),
      self,
      field('h', { kind: 'section' }),
      field('i', { kind: 'info' }),
      field('d', { kind: 'display' }),
    ];
    expect(conditionSources(all, self).map((f) => f.key)).toEqual(['a', 'd']);
  });

  it('always builds a condition the schema accepts, for every kind and operator', () => {
    const sources = [
      field('t'),
      field('n', { kind: 'number' }),
      field('d', { kind: 'date' }),
      field('b', { kind: 'boolean' }),
      choice,
    ];
    for (const source of sources)
      for (const op of opsFor(source)) {
        const cond = buildCond(source, op);
        expect(CondSchema.safeParse(cond).success, `${source.key} ${op}`).toBe(true);
      }
  });

  it('starts a choice on its first option and an "in" on a list of it', () => {
    expect(defaultCondValue(choice, 'eq')).toBe('annual');
    expect(defaultCondValue(choice, 'in')).toEqual(['annual']);
    expect(defaultCondValue(choice, 'filled')).toBeUndefined();
  });

  it('keeps the value when only the operator changes and it still fits', () => {
    const before = { field: 'type', op: 'eq' as const, value: 'other' };
    expect(buildCond(choice, 'neq', before)).toEqual({ field: 'type', op: 'neq', value: 'other' });
    expect(buildCond(choice, 'in', before)).toEqual({ field: 'type', op: 'in', value: ['annual'] });
    expect(buildCond(choice, 'filled', before)).toEqual({ field: 'type', op: 'filled' });
  });
});
