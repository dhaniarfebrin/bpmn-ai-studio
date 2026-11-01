import { describe, expect, it } from 'vitest';
import { parseOptionLines } from './optionLines';

describe('parseOptionLines', () => {
  it('makes an English key from each label and keeps the label as written', () => {
    expect(parseOptionLines('Annual leave\nSick leave')).toEqual([
      { value: 'annualLeave', label: 'Annual leave' },
      { value: 'sickLeave', label: 'Sick leave' },
    ]);
  });

  it('takes an explicit value before the colon', () => {
    expect(parseOptionLines('ann: Annual\n\n  sick : Sick  ')).toEqual([
      { value: 'ann', label: 'Annual' },
      { value: 'sick', label: 'Sick' },
    ]);
  });

  it('keeps values unique against the options already there and against each other', () => {
    const out = parseOptionLines('Other\nOther\nOther', ['other']);
    expect(out.map((o) => o.value)).toEqual(['other2', 'other3', 'other4']);
  });

  it('skips empty lines and lines without a label', () => {
    expect(parseOptionLines('\n  \nkey:\nOk')).toEqual([{ value: 'ok', label: 'Ok' }]);
  });
});
