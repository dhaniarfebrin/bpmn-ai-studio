import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from './useAppStore';

beforeEach(() => {
  localStorage.clear();
  useAppStore.setState({ lastUsage: null, sessionTokens: 0, sessionInput: 0, sessionOutput: 0 });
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
});
