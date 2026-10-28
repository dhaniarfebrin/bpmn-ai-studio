import { describe, expect, it } from 'vitest';
import { estimateCost, formatCost, getModelPrice } from './modelPricing';

describe('getModelPrice', () => {
  it('matches an exact model id for its provider', () => {
    expect(getModelPrice('openai', 'gpt-4.1-mini')).toEqual({ input: 0.4, output: 1.6 });
    expect(getModelPrice('anthropic', 'claude-haiku-4-5')).toEqual({ input: 1, output: 5 });
  });

  it('matches a dated snapshot of a priced model', () => {
    expect(getModelPrice('anthropic', 'claude-sonnet-4-5-20250929')).toEqual({ input: 3, output: 15 });
    expect(getModelPrice('openai', 'gpt-4.1-2025-04-14')).toEqual({ input: 2, output: 8 });
    expect(getModelPrice('openai', 'gpt-4.1-mini-2025-04-14')).toEqual({ input: 0.4, output: 1.6 });
  });

  it('never prices a different model that only shares a prefix', () => {
    expect(getModelPrice('openai', 'gpt-4.1-nano')).toBeNull();
    expect(getModelPrice('gemini', 'gemini-2.5-flash-lite')).toBeNull();
    expect(getModelPrice('openai', 'gpt-4.10')).toBeNull();
  });

  it('prices the two current DeepSeek models at peak cache-miss rates', () => {
    expect(getModelPrice('deepseek', 'deepseek-flash')).toEqual({ input: 0.3, output: 1.2 });
    expect(getModelPrice('deepseek', 'deepseek-v4-pro')).toEqual({ input: 1.32, output: 3.96 });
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
