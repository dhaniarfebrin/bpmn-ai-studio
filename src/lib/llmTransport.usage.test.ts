import { beforeEach, describe, expect, it, vi } from 'vitest';

const streamText = vi.hoisted(() => vi.fn());

vi.mock('ai', () => ({ streamText }));
const recordDiagnostic = vi.hoisted(() => vi.fn());

vi.mock('./diagnostics', () => ({ recordDiagnostic }));
vi.mock('@/lib/providers/buildModelInstance', () => ({
  buildModelInstance: vi.fn(async () => ({})),
}));

import { explainRichGraph } from './llmTransport';
import { getAdapter } from './providers';
import { estimateCost } from './modelPricing';
import type { ProviderId } from './providers';
import type { RichGraph } from './richGraphSchema';
import { useAppStore } from '@/store/useAppStore';

const graph = {
  version: 1,
  description: 'Test',
  meta: { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', originalPrompt: 'x', editHistory: [] },
  process: { id: 'P', name: 'P', kind: 'process' },
  elements: [{ id: 'S', type: 'bpmn:StartEvent', name: 'Start' }],
  flows: [],
} as RichGraph;

function reply(usage: object | undefined) {
  return {
    fullStream: (async function* () {
      yield { type: 'text-delta', text: 'It starts.' };
    })(),
    finishReason: Promise.resolve('stop'),
    usage: Promise.resolve(usage),
  };
}

const cachedCall = {
  inputTokens: 1000,
  outputTokens: 100,
  totalTokens: 1100,
  inputTokenDetails: { noCacheTokens: 200, cacheReadTokens: 800, cacheWriteTokens: 0 },
};

function useProvider(provider: ProviderId) {
  useAppStore.setState({ provider, apiKey: 'test-key', isConfigured: true, routerBaseUrl: 'http://x', routerModels: [] });
}

beforeEach(() => {
  streamText.mockReset();
  recordDiagnostic.mockReset();
  useAppStore.setState({ lastUsage: null, sessionTokens: 0, sessionInput: 0, sessionOutput: 0, sessionCost: 0, sessionUnpriced: false });
  useProvider('deepseek');
});

describe('usage recorded per call', () => {
  it('prices the call with its own model, cache hits at the cache rate', async () => {
    streamText.mockResolvedValue(reply(cachedCall));
    await explainRichGraph(graph, 'what is this?', 'deepseek-v4-pro');
    const state = useAppStore.getState();
    expect(state.lastUsage).toEqual({ input: 1000, output: 100, total: 1100, cachedInput: 800 });
    expect(state.sessionCost).toBeCloseTo((200 * 1.32 + 800 * 0.044 + 100 * 3.96) / 1_000_000, 9);
    expect(state.sessionUnpriced).toBe(false);
  });

  it('uses the provider default model when none is chosen', async () => {
    useProvider('openai');
    streamText.mockResolvedValue(reply(cachedCall));
    await explainRichGraph(graph, 'what is this?');
    const expected = estimateCost('openai', getAdapter('openai').defaultModel, { input: 1000, output: 100, cachedInput: 800 });
    expect(useAppStore.getState().sessionCost).toBeCloseTo(expected ?? NaN, 9);
  });

  it('keeps earlier cost after the provider and model change', async () => {
    useProvider('openai');
    streamText.mockResolvedValueOnce(reply({ inputTokens: 1_000_000, outputTokens: 0, totalTokens: 1_000_000 }));
    await explainRichGraph(graph, 'q', 'gpt-4.1'); // $2
    useProvider('deepseek');
    streamText.mockResolvedValueOnce(reply({ inputTokens: 1_000_000, outputTokens: 0, totalTokens: 1_000_000 }));
    await explainRichGraph(graph, 'q', 'deepseek-flash'); // $0.30
    expect(useAppStore.getState().sessionCost).toBeCloseTo(2.3);
  });

  it('flags a call on an unpriced model', async () => {
    useProvider('router');
    streamText.mockResolvedValue(reply(cachedCall));
    await explainRichGraph(graph, 'q', 'my-model');
    const state = useAppStore.getState();
    expect(state.sessionUnpriced).toBe(true);
    expect(state.sessionCost).toBe(0);
  });

  it('logs input, cached input, hit ratio and output for the call', async () => {
    streamText.mockResolvedValue(reply(cachedCall));
    await explainRichGraph(graph, 'q', 'deepseek-flash');
    expect(recordDiagnostic).toHaveBeenCalledWith('info', 'Usage', 'deepseek deepseek-flash: input 1000 (cached 800, hit 80%), output 100');
  });

  it('logs nothing when the provider reported no usage', async () => {
    streamText.mockResolvedValue(reply(undefined));
    await explainRichGraph(graph, 'q', 'deepseek-flash');
    expect(recordDiagnostic).not.toHaveBeenCalled();
    expect(useAppStore.getState().sessionCost).toBe(0);
  });
});
