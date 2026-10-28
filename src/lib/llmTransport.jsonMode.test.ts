import { beforeEach, describe, expect, it, vi } from 'vitest';

const streamText = vi.hoisted(() => vi.fn());

vi.mock('ai', () => ({ streamText }));
const recordDiagnostic = vi.hoisted(() => vi.fn());

vi.mock('./diagnostics', () => ({ recordDiagnostic }));
vi.mock('@/lib/providers/buildModelInstance', () => ({
  buildModelInstance: vi.fn(async () => ({})),
}));

import {
  analyzeRichGraph,
  analyzeRichGraphFromImage,
  determineIntent,
  editRichGraph,
  explainRichGraph,
  proposeGraphOps,
  repairRichGraph,
} from './llmTransport';
import { getAdapter } from './providers';
import type { ProviderId } from './providers';
import type { RichGraph } from './richGraphSchema';
import * as skill from './skill';
import { useAppStore } from '@/store/useAppStore';

const validGraph = JSON.stringify({
  version: 1,
  description: 'Test',
  meta: { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', originalPrompt: 'x', editHistory: [] },
  process: { id: 'P', name: 'P', kind: 'process' },
  elements: [{ id: 'S', type: 'bpmn:StartEvent', name: 'Start' }],
  flows: [],
});
const graph = JSON.parse(validGraph) as RichGraph;

function result(text: string) {
  return {
    fullStream: (async function* () {
      yield { type: 'text-delta', text };
    })(),
    finishReason: Promise.resolve('stop'),
    usage: Promise.resolve({ completionTokens: 7, totalTokens: 7 }),
  };
}

type CallArg = { output?: { responseFormat: PromiseLike<unknown> } };
const callAt = (n: number) => streamText.mock.calls[n]![0] as CallArg;

// streamText reports provider failures through onError and then ends the stream.
function failWith(error: Error) {
  return async (opts: { onError: (e: { error: unknown }) => void }) => {
    opts.onError({ error });
    return {
      fullStream: (async function* () {})(),
      get usage() {
        return Promise.reject(new Error('No output generated.'));
      },
    };
  };
}

const unsupported = Object.assign(new Error("Unsupported parameter: 'response_format' is not supported with this model."), {
  statusCode: 400,
});

function useProvider(provider: ProviderId) {
  useAppStore.setState({ provider, apiKey: 'test-key', isConfigured: true, routerBaseUrl: 'http://x', routerModels: [] });
}

beforeEach(() => {
  streamText.mockReset();
  recordDiagnostic.mockReset();
  useProvider('openai');
});

describe('adapter jsonMode', () => {
  it('maps each provider to its JSON mode', () => {
    const modes = (['openai', 'anthropic', 'gemini', 'deepseek', 'router'] as const).map(
      (id) => [id, getAdapter(id).jsonMode] as const,
    );
    expect(modes).toEqual([
      ['openai', 'openai'],
      ['anthropic', 'none'],
      ['gemini', 'gemini'],
      ['deepseek', 'openai'],
      ['router', 'none'],
    ]);
  });
});

describe('JSON mode request option', () => {
  it.each(['openai', 'gemini', 'deepseek'] as const)('asks %s for a JSON response', async (provider) => {
    useProvider(provider);
    streamText.mockResolvedValue(result(validGraph));
    await analyzeRichGraph('make a process');
    await expect(callAt(0).output?.responseFormat).resolves.toEqual({ type: 'json' });
  });

  it.each(['anthropic', 'router'] as const)('leaves %s on plain text parsing', async (provider) => {
    useProvider(provider);
    streamText.mockResolvedValue(result(validGraph));
    await analyzeRichGraph('make a process');
    expect(callAt(0).output).toBeUndefined();
  });

  const jsonCalls: Array<[string, () => Promise<unknown>]> = [
    ['analyze', () => analyzeRichGraph('p')],
    [
      'analyze from image',
      () => analyzeRichGraphFromImage({ name: 'a.png', dataUrl: 'data:image/png;base64,AA', mediaType: 'image/png' }, ''),
    ],
    ['edit', () => editRichGraph(graph, 'p')],
    ['repair', () => repairRichGraph(graph, ['e'], 'p')],
    ['ops plan', () => proposeGraphOps(graph, 'p').catch(() => undefined)],
    ['intent', () => determineIntent('p', graph)],
  ];
  it.each(jsonCalls)('is on for the %s call', async (_name, run) => {
    streamText.mockResolvedValue(result(validGraph));
    await run();
    await expect(callAt(0).output?.responseFormat).resolves.toEqual({ type: 'json' });
  });

  it('is off for the explain call, which returns prose', async () => {
    streamText.mockResolvedValue(result('It starts, then ends.'));
    await explainRichGraph(graph, 'what is this?');
    expect(callAt(0).output).toBeUndefined();
  });

  it('keeps the word JSON in every JSON-mode prompt, which OpenAI JSON mode requires', () => {
    for (const prompt of [
      skill.RICH_GRAPH_ANALYZE_PROMPT + skill.RICH_GRAPH_IMAGE_ADDENDUM,
      skill.RICH_GRAPH_EDIT_PROMPT,
      skill.RICH_GRAPH_REPAIR_PROMPT,
      skill.RICH_GRAPH_OPS_PROMPT,
      skill.RICH_GRAPH_INTENT_PROMPT,
    ]) {
      expect(prompt).toMatch(/json/i);
    }
  });
});

describe('JSON mode fallback', () => {
  it('retries once without JSON mode when the provider rejects the option', async () => {
    streamText.mockImplementationOnce(failWith(unsupported)).mockResolvedValueOnce(result(validGraph));
    const out = await analyzeRichGraph('make a process');
    expect(out.elements[0]?.id).toBe('S');
    expect(streamText).toHaveBeenCalledTimes(2);
    expect(callAt(0).output).toBeDefined();
    expect(callAt(1).output).toBeUndefined();
    expect(recordDiagnostic).toHaveBeenCalledWith('info', 'JSON mode unsupported', 'openai');
  });

  it('decides the fallback per call, so the schema retry tries JSON mode again', async () => {
    streamText
      .mockImplementationOnce(failWith(unsupported))
      .mockResolvedValueOnce(result('not json at all'))
      .mockResolvedValueOnce(result(validGraph));
    await analyzeRichGraph('make a process');
    // call 0 fails, call 1 is the fallback, call 2 is the schema retry (a new call, JSON mode on).
    expect(callAt(2).output).toBeDefined();
  });

  it('gives up after one fallback when the plain call fails too', async () => {
    streamText.mockImplementation(failWith(unsupported));
    await expect(analyzeRichGraph('make a process')).rejects.toBe(unsupported);
    expect(streamText).toHaveBeenCalledTimes(2);
  });

  it('does not fall back for an unrelated provider error', async () => {
    const authError = Object.assign(new Error('Authentication Fails'), { statusCode: 401 });
    streamText.mockImplementation(failWith(authError));
    await expect(analyzeRichGraph('make a process')).rejects.toBe(authError);
    expect(streamText).toHaveBeenCalledTimes(1);
    expect(recordDiagnostic).not.toHaveBeenCalledWith('info', 'JSON mode unsupported', expect.anything());
  });

  it('still retries a rate limit after a JSON-mode fallback', async () => {
    const limited = Object.assign(new Error('Rate limited'), { statusCode: 429 });
    streamText
      .mockImplementationOnce(failWith(unsupported))
      .mockImplementationOnce(failWith(limited))
      .mockResolvedValueOnce(result(validGraph));
    vi.useFakeTimers();
    const pending = analyzeRichGraph('make a process');
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(pending).resolves.toMatchObject({ elements: [{ id: 'S' }] });
    vi.useRealTimers();
    expect(streamText).toHaveBeenCalledTimes(3);
  });
});
