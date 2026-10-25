import { describe, expect, it } from 'vitest';
import { formatUsage, normalizeUsage } from './usage';

describe('usage', () => {
  it('reads AI SDK v5 token fields', () => {
    expect(normalizeUsage({ inputTokens: 120, outputTokens: 30, totalTokens: 150 })).toEqual({
      input: 120,
      output: 30,
      total: 150,
    });
  });

  it('reads legacy prompt/completion fields and derives the total', () => {
    expect(normalizeUsage({ promptTokens: 90, completionTokens: 10 })).toEqual({
      input: 90,
      output: 10,
      total: 100,
    });
  });

  it('returns null for missing or unusable usage', () => {
    expect(normalizeUsage(undefined)).toBeNull();
    expect(normalizeUsage(null)).toBeNull();
    expect(normalizeUsage({})).toBeNull();
    expect(normalizeUsage({ inputTokens: Number.NaN })).toBeNull();
  });

  it('formats only positive totals', () => {
    expect(formatUsage({ input: 1200, output: 300, total: 1500 })).toBe('1,500 tok');
    expect(formatUsage(null)).toBeNull();
    expect(formatUsage({ input: 0, output: 0, total: 0 })).toBeNull();
  });
});
