import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from './useAppStore';

beforeEach(() => {
  localStorage.clear();
  useAppStore.setState({
    lastUsage: null,
    sessionTokens: 0,
    sessionInput: 0,
    sessionOutput: 0,
    sessionCost: 0,
    sessionUnpriced: false,
  });
});

describe('session usage', () => {
  it('adds input and output tokens separately across requests', () => {
    const { recordUsage } = useAppStore.getState();
    recordUsage({ input: 1000, output: 200, total: 1200 });
    recordUsage({ input: 500, output: 100, total: 600 });
    const state = useAppStore.getState();
    expect(state.sessionInput).toBe(1500);
    expect(state.sessionOutput).toBe(300);
    expect(state.sessionTokens).toBe(1800);
  });

  it('keeps session usage out of persisted state', () => {
    useAppStore.getState().recordUsage({ input: 10, output: 5, total: 15 });
    useAppStore.getState().togglePropertiesPanel();
    const stored = JSON.parse(localStorage.getItem('bpmn-ai-storage') || '{}');
    expect(stored.state).not.toHaveProperty('sessionInput');
    expect(stored.state).not.toHaveProperty('sessionOutput');
  });

  it('keeps the session cost out of persisted state', () => {
    useAppStore.getState().recordUsage({ input: 10, output: 5, total: 15 }, { provider: 'openai', model: 'gpt-4.1' });
    useAppStore.getState().togglePropertiesPanel();
    const stored = JSON.parse(localStorage.getItem('bpmn-ai-storage') || '{}');
    expect(stored.state).not.toHaveProperty('sessionCost');
    expect(stored.state).not.toHaveProperty('sessionUnpriced');
  });
});

describe('session cost', () => {
  const call = (input: number, output: number, extra = {}) => ({ input, output, total: input + output, ...extra });

  it('prices each call with the provider and model it used, so a model switch keeps earlier cost', () => {
    const { recordUsage } = useAppStore.getState();
    recordUsage(call(1_000_000, 0), { provider: 'openai', model: 'gpt-4.1' }); // $2
    recordUsage(call(1_000_000, 0), { provider: 'openai', model: 'gpt-4.1-mini' }); // $0.40
    recordUsage(call(0, 1_000_000), { provider: 'deepseek', model: 'deepseek-flash' }); // $1.20
    const state = useAppStore.getState();
    expect(state.sessionCost).toBeCloseTo(3.6);
    expect(state.sessionUnpriced).toBe(false);
  });

  it('prices cached input at the cache-read rate', () => {
    useAppStore
      .getState()
      .recordUsage(call(1_000_000, 0, { cachedInput: 1_000_000 }), { provider: 'deepseek', model: 'deepseek-flash' });
    expect(useAppStore.getState().sessionCost).toBeCloseTo(0.006);
  });

  it('flags a call without a verified price, and keeps counting the priced ones', () => {
    const { recordUsage } = useAppStore.getState();
    recordUsage(call(1_000_000, 0), { provider: 'openai', model: 'gpt-4.1' });
    recordUsage(call(5000, 100), { provider: 'router', model: 'my-model' });
    recordUsage(call(1_000_000, 0), { provider: 'openai', model: 'gpt-4.1' });
    const state = useAppStore.getState();
    expect(state.sessionCost).toBeCloseTo(4);
    expect(state.sessionUnpriced).toBe(true);
    expect(state.sessionTokens).toBe(2_005_100);
  });

  it('flags a call that names no model', () => {
    useAppStore.getState().recordUsage(call(10, 5));
    expect(useAppStore.getState().sessionUnpriced).toBe(true);
    expect(useAppStore.getState().sessionCost).toBe(0);
  });

  it('does not flag a call that used no tokens', () => {
    useAppStore.getState().recordUsage(call(0, 0), { provider: 'router', model: 'my-model' });
    expect(useAppStore.getState().sessionUnpriced).toBe(false);
  });
});
