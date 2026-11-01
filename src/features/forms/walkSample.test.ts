import { describe, expect, it } from 'vitest';
import { field, form } from '@/lib/forms/testUtils';
import { validateValue } from './fieldRules';
import { sampleValue, sampleValues } from './walkSample';

const TODAY = new Date(2026, 2, 10);

describe('sample values', () => {
  it('guesses text from the key and the label', () => {
    expect(sampleValue(field('fullName', { label: 'Full name' }), {}, TODAY)).toBe('Rina Wijaya');
    expect(sampleValue(field('mail', { label: 'Email address', format: 'email' }), {}, TODAY)).toBe(
      'rina.wijaya@example.com'
    );
    expect(sampleValue(field('vendorName', { label: 'Vendor' }), {}, TODAY)).toBe(
      'PT Nusantara Jaya'
    );
    expect(sampleValue(field('note', { label: 'Anything else' }), {}, TODAY)).toBe(
      'Sample anything else'
    );
  });

  it('is the same every time', () => {
    const f = form([field('a'), field('qty', { kind: 'number' }), field('d', { kind: 'date' })]);
    expect(sampleValues(f, {}, TODAY)).toEqual(sampleValues(f, {}, TODAY));
  });

  it('keeps to the rules of the field', () => {
    const cases = [
      field('nik', { rules: { preset: 'nik' } }),
      field('phone', { format: 'phone' }),
      field('short', { rules: { maxLength: 5 } }),
      field('long', { rules: { minLength: 30 } }),
      field('n', { kind: 'number', rules: { min: 10, max: 12 } }),
      field('step', { kind: 'number', rules: { min: 1, max: 100, step: 5 } }),
      field('amount', { kind: 'currency', currency: 'IDR', rules: { max: 1_000_000 } }),
      field('when', { kind: 'date', rules: { disallowPast: true, dateMin: 'today+14' } }),
      field('until', { kind: 'date', rules: { dateMax: 'today+2' } }),
    ];
    for (const c of cases)
      expect(validateValue(c, sampleValue(c, {}, TODAY), TODAY), c.key).toBeNull();
  });

  it('puts an end date after a start date', () => {
    const start = sampleValue(field('startDate', { kind: 'date', label: 'Start date' }), {}, TODAY);
    const end = sampleValue(field('endDate', { kind: 'date', label: 'End date' }), {}, TODAY);
    expect(start).toBe('2026-03-11');
    expect(end).toBe('2026-03-15');
  });

  it('picks the first choice, ticks the first box and says yes', () => {
    const options = [
      { value: 'a', label: 'Alpha' },
      { value: 'b', label: 'Beta' },
    ];
    expect(sampleValue(field('s', { kind: 'select', options }), {}, TODAY)).toBe('a');
    expect(sampleValue(field('r', { kind: 'radio', options, defaultValue: 'b' }), {}, TODAY)).toBe(
      'b'
    );
    expect(sampleValue(field('c', { kind: 'checklist', options }), {}, TODAY)).toEqual(['a']);
    expect(sampleValue(field('ok', { kind: 'boolean' }), {}, TODAY)).toBe(true);
  });

  it('gives a display field the data of the earlier steps, and layout nothing', () => {
    expect(sampleValue(field('fullName', { kind: 'display' }), { fullName: 'Budi' }, TODAY)).toBe(
      'Budi'
    );
    expect(sampleValue(field('x', { kind: 'display' }), {}, TODAY)).toBeUndefined();
    expect(sampleValue(field('h', { kind: 'section' }), {}, TODAY)).toBeUndefined();
    expect(sampleValue(field('f', { kind: 'file' }), {}, TODAY)).toBeUndefined();
  });
});
