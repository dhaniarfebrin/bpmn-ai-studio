import { describe, expect, it } from 'vitest';
import { describeUsage, formatUsage, normalizeUsage } from './usage';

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

  it('reads cached input and cache writes from the AI SDK v6 input token details', () => {
    expect(
      normalizeUsage({
        inputTokens: 1000,
        outputTokens: 50,
        totalTokens: 1050,
        inputTokenDetails: { noCacheTokens: 100, cacheReadTokens: 800, cacheWriteTokens: 100 },
      }),
    ).toEqual({ input: 1000, output: 50, total: 1050, cachedInput: 800, cacheWrite: 100 });
  });

  it('falls back to the deprecated cachedInputTokens field', () => {
    expect(normalizeUsage({ inputTokens: 500, outputTokens: 5, cachedInputTokens: 300 })).toMatchObject({
      input: 500,
      cachedInput: 300,
    });
  });

  it('leaves the cache fields out when nothing was cached, or when the numbers are unusable', () => {
    const plain = { input: 500, output: 5, total: 505 };
    expect(normalizeUsage({ inputTokens: 500, outputTokens: 5, inputTokenDetails: { cacheReadTokens: 0 } })).toStrictEqual(plain);
    expect(normalizeUsage({ inputTokens: 500, outputTokens: 5, inputTokenDetails: {} })).toStrictEqual(plain);
    expect(normalizeUsage({ inputTokens: 500, outputTokens: 5, cachedInputTokens: Number.NaN })).toStrictEqual(plain);
    expect(normalizeUsage({ inputTokens: 500, outputTokens: 5, inputTokenDetails: { cacheReadTokens: -4 } })).toStrictEqual(plain);
  });

  it('never reports more cached tokens than input tokens', () => {
    expect(
      normalizeUsage({ inputTokens: 100, outputTokens: 1, inputTokenDetails: { cacheReadTokens: 700, cacheWriteTokens: 90 } }),
    ).toStrictEqual({ input: 100, output: 1, total: 101, cachedInput: 100 });
  });

  it('describes a call with its cache hit ratio', () => {
    expect(describeUsage({ input: 1000, output: 50, total: 1050, cachedInput: 800 })).toBe(
      'input 1000 (cached 800, hit 80%), output 50',
    );
    expect(describeUsage({ input: 1000, output: 50, total: 1050, cachedInput: 800, cacheWrite: 100 })).toBe(
      'input 1000 (cached 800, hit 80%, cache write 100), output 50',
    );
    expect(describeUsage({ input: 1000, output: 50, total: 1050 })).toBe('input 1000 (cached 0, hit 0%), output 50');
    expect(describeUsage({ input: 0, output: 0, total: 0 })).toBe('input 0 (cached 0, hit 0%), output 0');
  });

  it('formats only positive totals', () => {
    expect(formatUsage({ input: 1200, output: 300, total: 1500 })).toBe('1,500 tok');
    expect(formatUsage(null)).toBeNull();
    expect(formatUsage({ input: 0, output: 0, total: 0 })).toBeNull();
  });
});
