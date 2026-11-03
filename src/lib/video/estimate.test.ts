import { describe, expect, it } from 'vitest';
import { estimateCostLine, estimateNarration } from './estimate';
import { NARRATION_SYSTEM_PROMPT } from './narration';
import { buildScenarios } from './scenarios';
import { onboarding, TODAY, trEn } from './testkit';

const set = buildScenarios(onboarding, {}, {}, trEn, {
  detail: 'summary',
  today: TODAY,
  locale: 'en',
});

describe('estimateNarration', () => {
  it('is zero for no scenarios', () => {
    expect(estimateNarration([], NARRATION_SYSTEM_PROMPT)).toEqual({
      calls: 0,
      input: 0,
      output: 0,
    });
  });

  it('makes one call per scenario and grows with the scenes', () => {
    const one = estimateNarration(set.scenarios.slice(0, 1), NARRATION_SYSTEM_PROMPT);
    const all = estimateNarration(set.scenarios, NARRATION_SYSTEM_PROMPT);
    expect(one.calls).toBe(1);
    expect(all.calls).toBe(set.scenarios.length);
    expect(all.input).toBeGreaterThan(one.input);
    expect(all.output).toBeGreaterThan(one.output);
  });

  it('counts the lane names that the real payload carries', () => {
    const bare = estimateNarration(set.scenarios, NARRATION_SYSTEM_PROMPT);
    const named = estimateNarration(
      set.scenarios,
      NARRATION_SYSTEM_PROMPT,
      'English',
      () => 'A very long lane name for the test'
    );
    expect(named.input).toBeGreaterThan(bare.input);
  });
});

describe('estimateCostLine', () => {
  const estimate = estimateNarration(set.scenarios.slice(0, 2), NARRATION_SYSTEM_PROMPT);

  it('says 0 tokens with AI off', () => {
    expect(
      estimateCostLine({ ai: false, estimate, provider: 'deepseek', model: 'deepseek-flash' }, trEn)
    ).toBe('0 tokens, rendering runs in your browser');
  });

  it('shows tokens and a price for a priced model', () => {
    const line = estimateCostLine(
      { ai: true, estimate, provider: 'deepseek', model: 'deepseek-flash' },
      trEn
    );
    expect(line).toContain('input +');
    expect(line).toContain('in 2 calls');
    expect(line).toMatch(/< \$0\.01|≈ \$/);
  });

  it('shows tokens only for a model without a verified price', () => {
    const line = estimateCostLine(
      { ai: true, estimate, provider: 'deepseek', model: 'unknown-model' },
      trEn
    );
    expect(line).toContain('Tokens only');
    expect(line).not.toContain('$');
  });
});
