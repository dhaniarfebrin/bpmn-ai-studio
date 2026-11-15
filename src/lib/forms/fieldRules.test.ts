import { describe, expect, it } from 'vitest';
import { field } from '@/lib/forms/testUtils';
import { PRESET_PATTERNS, resolveDateBound, validateValue } from './fieldRules';

const NOW = new Date(2026, 10, 1, 9, 30);

describe('resolveDateBound', () => {
  it('turns today and offsets into ISO dates, and keeps a fixed date', () => {
    expect(resolveDateBound('today', NOW)).toBe('2026-11-01');
    expect(resolveDateBound('today+7', NOW)).toBe('2026-11-08');
    expect(resolveDateBound('today-3', NOW)).toBe('2026-10-29');
    expect(resolveDateBound('2027-01-15', NOW)).toBe('2027-01-15');
  });
});

describe('presets', () => {
  it('accept the shapes they are named for', () => {
    expect(PRESET_PATTERNS.nik.test('3171234567890001')).toBe(true);
    expect(PRESET_PATTERNS.nik.test('12345')).toBe(false);
    expect(PRESET_PATTERNS.phoneId.test('081234567890')).toBe(true);
    expect(PRESET_PATTERNS.phoneId.test('+6281234567890')).toBe(true);
    expect(PRESET_PATTERNS.phoneId.test('12345')).toBe(false);
    expect(PRESET_PATTERNS.postalCodeId.test('40115')).toBe(true);
    expect(PRESET_PATTERNS.email.test('rina@example.com')).toBe(true);
    expect(PRESET_PATTERNS.email.test('rina@')).toBe(false);
    expect(PRESET_PATTERNS.npwp.test('01.234.567.8-901.000')).toBe(true);
  });
});

describe('validateValue', () => {
  it('asks for a required value and lets an optional one be empty', () => {
    expect(validateValue(field('a', { required: true }), '')).toEqual({ code: 'required' });
    expect(validateValue(field('a', { required: true }), undefined)).toEqual({ code: 'required' });
    expect(validateValue(field('a'), '')).toBeNull();
  });

  it('counts false as an answer for a yes/no field and an empty list as none', () => {
    const yesNo = field('ok', { kind: 'boolean', required: true });
    expect(validateValue(yesNo, false)).toBeNull();
    expect(validateValue(yesNo, undefined)).toEqual({ code: 'required' });
    expect(validateValue(field('c', { kind: 'checklist', required: true }), [])).toEqual({
      code: 'required',
    });
  });

  it('checks text length, preset and format', () => {
    const text = field('t', { rules: { minLength: 3, maxLength: 5 } });
    expect(validateValue(text, 'ab')).toEqual({ code: 'minLength', params: { n: 3 } });
    expect(validateValue(text, 'abcdef')).toEqual({ code: 'maxLength', params: { n: 5 } });
    expect(validateValue(text, 'abcd')).toBeNull();
    expect(validateValue(field('n', { rules: { preset: 'nik' } }), '123')).toEqual({
      code: 'preset.nik',
    });
    expect(validateValue(field('e', { format: 'email' }), 'nope')).toEqual({
      code: 'preset.email',
    });
    expect(validateValue(field('u', { format: 'url' }), 'example.com')).toEqual({ code: 'url' });
  });

  it('checks number range and rejects text', () => {
    const n = field('n', { kind: 'number', rules: { min: 1, max: 10 } });
    expect(validateValue(n, '0')).toEqual({ code: 'min', params: { n: 1 } });
    expect(validateValue(n, 11)).toEqual({ code: 'max', params: { n: 10 } });
    expect(validateValue(n, 'abc')).toEqual({ code: 'number' });
    expect(validateValue(n, '5')).toBeNull();
  });

  it('checks date bounds against today', () => {
    const date = field('d', { kind: 'date', rules: { dateMin: 'today', dateMax: 'today+7' } });
    expect(validateValue(date, '2026-10-31', NOW)).toEqual({
      code: 'dateMin',
      params: { date: '2026-11-01' },
    });
    expect(validateValue(date, '2026-11-09', NOW)).toEqual({
      code: 'dateMax',
      params: { date: '2026-11-08' },
    });
    expect(validateValue(date, '2026-11-03', NOW)).toBeNull();
    expect(
      validateValue(field('p', { kind: 'date', rules: { disallowPast: true } }), '2026-10-01', NOW)
    ).toEqual({ code: 'past' });
  });
});
