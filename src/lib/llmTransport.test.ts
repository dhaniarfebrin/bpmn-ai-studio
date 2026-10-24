import { beforeEach, describe, expect, it, vi } from 'vitest';

const streamText = vi.hoisted(() => vi.fn());

vi.mock('ai', () => ({ streamText }));
vi.mock('@/lib/providers/buildModelInstance', () => ({
  buildModelInstance: vi.fn(async () => ({})),
}));

import { analyzeRichGraph, streamLLMResponse } from './llmTransport';
import { useAppStore } from '@/store/useAppStore';

const validGraph = JSON.stringify({
  version: 1,
  description: 'Test',
  meta: { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', originalPrompt: 'x', editHistory: [] },
  process: { id: 'P', name: 'P', kind: 'process' },
  elements: [{ id: 'S', type: 'bpmn:StartEvent', name: 'Start' }],
  flows: [],
});

function result(text: string, finishReason = 'stop', completionTokens = 7) {
  return {
    textStream: (async function* () {
      yield text;
    })(),
    finishReason: Promise.resolve(finishReason),
    usage: Promise.resolve({ completionTokens, totalTokens: completionTokens }),
  };
}

beforeEach(() => {
  streamText.mockReset();
  useAppStore.setState({
    provider: 'openai',
    apiKey: 'test-key',
    isConfigured: true,
    propertiesPanelCollapsed: false,
    availableModels: [],
    routerBaseUrl: '',
    routerModels: [],
    richGraph: null,
    bpmnImportWarnings: [],
  });
});

describe('llmTransport', () => {
  it('reports completion usage on the finish event', async () => {
    streamText.mockResolvedValue(result('hello', 'stop', 11));
    const events = [];
    for await (const event of streamLLMResponse([{ role: 'user', content: 'hi' }], 'system')) {
      events.push(event);
    }
    const finish = events.at(-1);
    expect(finish).toMatchObject({
      type: 'finish',
      finishReason: 'stop',
      usage: { completionTokens: 11 },
    });
  });

  it('retries a length-truncated response and parses the compact result', async () => {
    streamText
      .mockResolvedValueOnce(result('{"version":1,"description":"cut', 'length', 100))
      .mockResolvedValueOnce(result(validGraph, 'stop', 20));

    const graph = await analyzeRichGraph('make a process');
    expect(streamText).toHaveBeenCalledTimes(2);
    expect(graph.elements[0]?.id).toBe('S');
  });
});
