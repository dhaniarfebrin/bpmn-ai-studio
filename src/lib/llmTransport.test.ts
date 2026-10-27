import { beforeEach, describe, expect, it, vi } from 'vitest';

const streamText = vi.hoisted(() => vi.fn());

vi.mock('ai', () => ({ streamText }));
const recordDiagnostic = vi.hoisted(() => vi.fn());

vi.mock('./diagnostics', () => ({ recordDiagnostic }));
vi.mock('@/lib/providers/buildModelInstance', () => ({
  buildModelInstance: vi.fn(async () => ({})),
}));

import { analyzeRichGraph, editRichGraph, historyBlock, streamLLMResponse } from './llmTransport';
import type { RichGraph } from './richGraphSchema';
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
  recordDiagnostic.mockReset();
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

  it('records a diagnostic before the truncation retry', async () => {
    streamText
      .mockResolvedValueOnce(result('{"version":1,"description":"cut', 'length', 100))
      .mockResolvedValueOnce(result(validGraph, 'stop', 20));
    await analyzeRichGraph('make a process');
    expect(recordDiagnostic).toHaveBeenCalledWith('warn', 'Truncation retry', expect.anything());
  });

  it('records a diagnostic before the schema retry', async () => {
    streamText
      .mockResolvedValueOnce(result('not json at all'))
      .mockResolvedValueOnce(result(validGraph));
    await analyzeRichGraph('make a process');
    expect(recordDiagnostic).toHaveBeenCalledWith('warn', 'Schema retry', expect.any(String));
  });
});

function graphWithHistory(prompts: string[]): RichGraph {
  const base = JSON.parse(validGraph) as RichGraph;
  base.meta.editHistory = prompts.map((prompt, i) => ({
    timestamp: `2026-01-01T00:00:0${i}.000Z`,
    prompt,
    summary: 's',
  }));
  return base;
}

describe('historyBlock', () => {
  it('returns an empty string without history', () => {
    expect(historyBlock(graphWithHistory([]))).toBe('');
  });

  it('keeps the last five prompts, oldest first', () => {
    const block = historyBlock(graphWithHistory(['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7']));
    expect(block).toBe('\n\n[HISTORY]\n- p3\n- p4\n- p5\n- p6\n- p7');
  });
});

describe('editRichGraph', () => {
  it('sends [HISTORY] between [STATE] and [REQ]', async () => {
    streamText.mockResolvedValue(result(validGraph));
    await editRichGraph(graphWithHistory(['first']), 'next');
    const call = streamText.mock.calls[0]![0] as { messages: { content: string }[] };
    expect(call.messages[0]!.content).toMatch(
      /\[STATE\]\n\{.*\}\n\n\[HISTORY\]\n- first\n\n\[REQ\]\nnext/s,
    );
  });
});
