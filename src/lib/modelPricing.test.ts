import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { estimateCost, formatCost, getModelPrice } from './modelPricing';

describe('getModelPrice', () => {
  it('matches an exact model id for its provider', () => {
    expect(getModelPrice('openai', 'gpt-4.1-mini')).toMatchObject({ input: 0.4, output: 1.6 });
    expect(getModelPrice('anthropic', 'claude-haiku-4-5')).toMatchObject({ input: 1, output: 5 });
  });

  it('matches a dated snapshot of a priced model', () => {
    expect(getModelPrice('anthropic', 'claude-sonnet-4-5-20250929')).toMatchObject({ input: 3, output: 15 });
    expect(getModelPrice('openai', 'gpt-4.1-2025-04-14')).toMatchObject({ input: 2, output: 8 });
    expect(getModelPrice('openai', 'gpt-4.1-mini-2025-04-14')).toMatchObject({ input: 0.4, output: 1.6 });
  });

  it('never prices a different model that only shares a prefix', () => {
    expect(getModelPrice('openai', 'gpt-4.1-nano')).toBeNull();
    expect(getModelPrice('gemini', 'gemini-2.5-flash-lite')).toBeNull();
    expect(getModelPrice('openai', 'gpt-4.10')).toBeNull();
  });

  it('prices the current default models of each provider', () => {
    expect(getModelPrice('anthropic', 'claude-sonnet-5-5')).toMatchObject({ input: 2, output: 10, cachedInput: 0.1, cacheWrite: 2.5 });
    expect(getModelPrice('openai', 'gpt-6-luna')).toMatchObject({ input: 0.1, output: 0.5, cachedInput: 0.01 });
    expect(getModelPrice('gemini', 'gemini-3.5-flash-lite')).toMatchObject({ input: 0.3, output: 2.5, cachedInput: 0.03 });
    expect(getModelPrice('anthropic', 'claude-sonnet-5-5-20261001')).toMatchObject({ input: 2 });
  });

  it('prices the two current DeepSeek models at peak cache-miss rates', () => {
    expect(getModelPrice('deepseek', 'deepseek-flash')).toMatchObject({ input: 0.3, output: 1.2 });
    expect(getModelPrice('deepseek', 'deepseek-v4-pro')).toMatchObject({ input: 1.32, output: 3.96 });
    expect(getModelPrice('router', 'deepseek-flash')).toBeNull();
  });

  it('returns null for unknown models, other providers and inherited keys', () => {
    expect(getModelPrice('openai', 'some-future-model')).toBeNull();
    expect(getModelPrice('anthropic', 'gpt-4.1')).toBeNull();
    expect(getModelPrice('router', 'gpt-4.1')).toBeNull();
    expect(getModelPrice('openai', 'constructor')).toBeNull();
    expect(getModelPrice('openai', '')).toBeNull();
  });
});

// Cache rates per 1M tokens, checked 2026-10-29 on each provider's official pricing page (see modelPricing.ts).
describe('cache rates', () => {
  it.each([
    ['openai', 'gpt-4.1', 0.5],
    ['openai', 'gpt-4.1-mini', 0.1],
    ['anthropic', 'claude-sonnet-4-5', 0.3],
    ['anthropic', 'claude-haiku-4-5', 0.1],
    ['gemini', 'gemini-2.5-flash', 0.03],
    ['gemini', 'gemini-2.5-pro', 0.125],
    ['deepseek', 'deepseek-flash', 0.006],
    ['deepseek', 'deepseek-v4-pro', 0.044],
  ] as const)('prices cached input of %s %s at %f', (provider, model, cachedInput) => {
    expect(getModelPrice(provider, model)?.cachedInput).toBe(cachedInput);
  });

  it('prices Anthropic cache writes at the 5-minute rate the ephemeral breakpoint uses', () => {
    expect(getModelPrice('anthropic', 'claude-sonnet-4-5')?.cacheWrite).toBe(3.75);
    expect(getModelPrice('anthropic', 'claude-haiku-4-5')?.cacheWrite).toBe(1.25);
    expect(getModelPrice('openai', 'gpt-4.1')?.cacheWrite).toBeUndefined();
  });
});

describe('estimateCost with cache', () => {
  it('prices cached input at the cache-read rate and the rest at the input rate', () => {
    // gpt-4.1: 200k fresh at $2 + 800k cached at $0.50 + 100k out at $8
    expect(estimateCost('openai', 'gpt-4.1', { input: 1_000_000, output: 100_000, cachedInput: 800_000 })).toBeCloseTo(
      0.4 + 0.4 + 0.8,
    );
  });

  it('prices Anthropic cache writes above base input', () => {
    // sonnet: 100k fresh at $3 + 600k read at $0.30 + 300k written at $3.75 + 10k out at $15
    expect(
      estimateCost('anthropic', 'claude-sonnet-4-5', { input: 1_000_000, output: 10_000, cachedInput: 600_000, cacheWrite: 300_000 }),
    ).toBeCloseTo(0.3 + 0.18 + 1.125 + 0.15);
  });

  it('bills a cache write at the full input rate when the model has no verified write rate', () => {
    expect(estimateCost('openai', 'gpt-4.1', { input: 1_000_000, output: 0, cacheWrite: 500_000 })).toBeCloseTo(2);
  });

  it('is unchanged when nothing was cached', () => {
    expect(estimateCost('deepseek', 'deepseek-flash', { input: 10_000, output: 2_000 })).toBeCloseTo(0.0054);
  });

  it('never prices more cached tokens than input tokens', () => {
    expect(estimateCost('openai', 'gpt-4.1', { input: 1_000_000, output: 0, cachedInput: 5_000_000 })).toBeCloseTo(0.5);
  });
});

describe('estimateCost', () => {
  it('prices input and output tokens separately per 1M tokens', () => {
    // 1M in at $2 + 0.5M out at $8
    expect(estimateCost('openai', 'gpt-4.1', { input: 1_000_000, output: 500_000 })).toBeCloseTo(6);
    expect(estimateCost('openai', 'gpt-4.1-mini', { input: 10_000, output: 2_000 })).toBeCloseTo(0.0072);
  });

  it('returns null when the model has no verified price', () => {
    expect(estimateCost('deepseek', 'deepseek-chat', { input: 1000, output: 1000 })).toBeNull();
    expect(estimateCost('deepseek', 'deepseek-reasoner', { input: 1000, output: 1000 })).toBeNull();
    expect(estimateCost('router', 'mock', { input: 1000, output: 1000 })).toBeNull();
  });

  it('returns null before any tokens are used', () => {
    expect(estimateCost('openai', 'gpt-4.1', { input: 0, output: 0 })).toBeNull();
  });
});

describe('formatCost', () => {
  it('shows amounts under one cent as "< $0.01"', () => {
    expect(formatCost(0.0004)).toBe('< $0.01');
    expect(formatCost(0.0099)).toBe('< $0.01');
  });

  it('rounds larger amounts to cents with an approximate sign', () => {
    expect(formatCost(0.01)).toBe('≈ $0.01');
    expect(formatCost(0.456)).toBe('≈ $0.46');
    expect(formatCost(12.3)).toBe('≈ $12.30');
  });
});

describe('Studio pricing', () => {
  it('prices deepseek-flash from the deepseek table', () => {
    expect(getModelPrice('studio', 'deepseek-flash')).toEqual(getModelPrice('deepseek', 'deepseek-flash'));
    expect(estimateCost('studio', 'deepseek-flash', { input: 1_000_000, output: 0 })).toBeCloseTo(0.3);
  });

  it('keeps the Go proxy prices in step with deepseek-flash', () => {
    // api/internal/ai/pricing.go charges the budget; a drifted price would make the kill switch lie.
    const go = readFileSync(resolve(__dirname, '../../api/internal/ai/pricing.go'), 'utf8');
    const match = go.match(/flashPrice\s*=\s*price\{Input:\s*([\d.]+),\s*Output:\s*([\d.]+),\s*CachedInput:\s*([\d.]+)\}/);
    expect(match, 'flashPrice line not found in pricing.go').not.toBeNull();
    const price = getModelPrice('deepseek', 'deepseek-flash')!;
    expect([Number(match![1]), Number(match![2]), Number(match![3])]).toEqual([price.input, price.output, price.cachedInput]);
  });
});
