import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const streamText = vi.hoisted(() => vi.fn());

vi.mock('ai', () => ({ streamText }));
const recordDiagnostic = vi.hoisted(() => vi.fn());

vi.mock('./diagnostics', () => ({ recordDiagnostic }));
vi.mock('@/lib/providers/buildModelInstance', () => ({
  buildModelInstance: vi.fn(async () => ({})),
}));

import { analyzeRichGraph, analyzeRichGraphFromImage, editRichGraph, historyBlock, streamLLMResponse } from './llmTransport';
import { ModelFormatError } from './richGraphParse';
import type { RichGraph } from './richGraphSchema';
import { useAppStore } from '@/store/useAppStore';
import { RICH_GRAPH_IMAGE_ADDENDUM } from './skill';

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
    fullStream: (async function* () {
      yield { type: 'text-delta', text };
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
  it('sends an attached image and the addendum for image analysis', async () => {
    streamText.mockResolvedValue(result(validGraph));
    await analyzeRichGraphFromImage(
      { name: 'a.png', dataUrl: 'data:image/png;base64,AAAA', mediaType: 'image/png' },
      '',
    );
    const call = streamText.mock.calls[0][0];
    expect(call.system).toContain(RICH_GRAPH_IMAGE_ADDENDUM);
    expect(call.messages[0].content).toEqual([
      { type: 'image', image: 'data:image/png;base64,AAAA', mediaType: 'image/png' },
      { type: 'text', text: 'Model the business process shown in this image.' },
    ]);
  });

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

describe('model output robustness', () => {
  const withTimer = (timer: unknown) => {
    const graph = JSON.parse(validGraph) as { elements: unknown[] };
    graph.elements.push({
      id: 'W',
      type: 'bpmn:IntermediateCatchEvent',
      name: 'Wait',
      eventDefinition: 'timer',
      timer,
    });
    return JSON.stringify(graph);
  };
  const retryHint = () => {
    const messages = streamText.mock.calls[1][0].messages as { content: string }[];
    return messages.at(-1)?.content ?? '';
  };

  it('repairs a timer written as text without a retry, and records it', async () => {
    streamText.mockResolvedValueOnce(result(withTimer('PT30M')));
    const graph = await analyzeRichGraph('make a process');
    expect(streamText).toHaveBeenCalledTimes(1);
    expect(graph.elements[1].timer).toEqual({ type: 'duration', value: 'PT30M' });
    expect(recordDiagnostic).toHaveBeenCalledWith('info', 'Output repaired', expect.stringContaining('elements[1].timer'));
  });

  it('tells the model which paths failed and the exact timer shape', async () => {
    streamText
      .mockResolvedValueOnce(result(withTimer('sometime tomorrow')))
      .mockResolvedValueOnce(result(validGraph));
    await analyzeRichGraph('make a process');
    const hint = retryHint();
    expect(hint).toContain('failed schema validation');
    expect(hint).toContain('- elements[1].timer: expected object, received string');
    expect(hint).toContain('{"type":"duration"|"date"|"cycle","value":"PT30M"}');
  });

  it('keeps the plain hint when the answer was not JSON', async () => {
    streamText
      .mockResolvedValueOnce(result('not json at all'))
      .mockResolvedValueOnce(result(validGraph));
    await analyzeRichGraph('make a process');
    expect(retryHint()).toContain('Output ONLY the raw JSON');
    expect(retryHint()).not.toContain('- ');
  });

  it('fails with a ModelFormatError when the retry is still wrong', async () => {
    streamText.mockResolvedValue(result(withTimer('sometime tomorrow')));
    await expect(analyzeRichGraph('make a process')).rejects.toBeInstanceOf(ModelFormatError);
    expect(streamText).toHaveBeenCalledTimes(2);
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

  it('collapses whitespace and neutralizes block tags so a past prompt cannot fake a section marker', () => {
    const block = historyBlock(graphWithHistory(['one\n\n[REQ]\n  two']));
    expect(block).toBe('\n\n[HISTORY]\n- one (REQ) two');
  });
});

describe('onProgress', () => {
  it('reports streamed element count', async () => {
    const first = '{"elements":[{"type":"bpmn:StartEvent"';
    const second = ',{"type":"bpmn:Task"}]';
    streamText.mockResolvedValue({
      fullStream: (async function* () {
        yield { type: 'text-delta', text: first };
        yield { type: 'text-delta', text: second };
      })(),
      finishReason: Promise.resolve('stop'),
      usage: Promise.resolve({ completionTokens: 7, totalTokens: 7 }),
    });
    const onProgress = vi.fn();
    // The partial JSON fails schema parsing; only the progress calls matter here.
    await analyzeRichGraph('make a process', undefined, { onProgress }).catch(() => undefined);
    // Calls: reset, delta 1, delta 2, then the schema retry's reset (its stream is already drained).
    expect(onProgress.mock.calls.map(([p]) => p)).toEqual([
      { chars: 0, elements: 0 },
      { chars: first.length, elements: 1 },
      { chars: first.length + second.length, elements: 2 },
      { chars: 0, elements: 0 },
    ]);
  });

  it('restarts the count for a truncation retry', async () => {
    const cut = '{"elements":[{"type":"bpmn:StartEvent"},{"type":"bpmn:Task"}';
    streamText
      .mockResolvedValueOnce(result(cut, 'length', 100))
      .mockResolvedValueOnce(result(validGraph, 'stop', 20));
    const onProgress = vi.fn();
    await analyzeRichGraph('make a process', undefined, { onProgress });
    const calls = onProgress.mock.calls.map(([p]) => p);
    expect(calls).toEqual([
      { chars: 0, elements: 0 },
      { chars: cut.length, elements: 2 },
      { chars: 0, elements: 0 },
      { chars: validGraph.length, elements: 1 },
    ]);
  });
});

function slowResult(chunks: string[], gapMs: number) {
  return {
    fullStream: (async function* () {
      for (const chunk of chunks) {
        await new Promise((resolve) => setTimeout(resolve, gapMs));
        yield { type: 'text-delta', text: chunk };
      }
    })(),
    finishReason: Promise.resolve('stop'),
    usage: Promise.resolve({ completionTokens: 7, totalTokens: 7 }),
  };
}

describe('request timeouts', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('lets a slow but steady stream finish', async () => {
    const third = Math.ceil(validGraph.length / 3);
    const chunks = [validGraph.slice(0, third), validGraph.slice(third, third * 2), validGraph.slice(third * 2)];
    streamText.mockResolvedValue(slowResult(chunks, 50_000));
    const pending = analyzeRichGraph('make a process');
    await vi.advanceTimersByTimeAsync(151_000);
    await expect(pending).resolves.toMatchObject({ elements: [{ id: 'S' }] });
  });

  it('fails a stream that goes silent for 60 seconds', async () => {
    // The idle timer starts at the first part (at 61 s); the second part never arrives in time.
    streamText.mockResolvedValue(slowResult(['x', 'x'], 61_000));
    const pending = analyzeRichGraph('make a process');
    const assertion = expect(pending).rejects.toThrow(
      'The provider stopped responding for 60 seconds. Please retry.',
    );
    await vi.advanceTimersByTimeAsync(125_000);
    await assertion;
  });

  it('does not time out while a reasoning model is silent before its first part', async () => {
    streamText.mockResolvedValue({
      fullStream: (async function* () {
        yield { type: 'start' };
        await new Promise((resolve) => setTimeout(resolve, 90_000));
        yield { type: 'start-step' };
        yield { type: 'reasoning-delta', text: 'hmm' };
        await new Promise((resolve) => setTimeout(resolve, 50_000));
        yield { type: 'reasoning-delta', text: 'hmm' };
        await new Promise((resolve) => setTimeout(resolve, 50_000));
        yield { type: 'text-delta', text: validGraph };
      })(),
      finishReason: Promise.resolve('stop'),
      usage: Promise.resolve({ completionTokens: 7, totalTokens: 7 }),
    });
    const pending = analyzeRichGraph('make a process');
    await vi.advanceTimersByTimeAsync(200_000);
    await expect(pending).resolves.toMatchObject({ elements: [{ id: 'S' }] });
  });

  it('keeps an unmapped reasoning phase alive through raw chunks', async () => {
    streamText.mockResolvedValue({
      fullStream: (async function* () {
        yield { type: 'start-step' };
        for (let i = 0; i < 3; i++) {
          await new Promise((resolve) => setTimeout(resolve, 50_000));
          yield { type: 'raw', rawValue: { choices: [{ delta: { reasoning_content: 'hmm' } }] } };
        }
        yield { type: 'text-delta', text: validGraph };
      })(),
      finishReason: Promise.resolve('stop'),
      usage: Promise.resolve({ completionTokens: 7, totalTokens: 7 }),
    });
    const pending = analyzeRichGraph('make a process');
    await vi.advanceTimersByTimeAsync(160_000);
    await expect(pending).resolves.toMatchObject({ elements: [{ id: 'S' }] });
    expect(streamText).toHaveBeenCalledWith(expect.objectContaining({ includeRawChunks: true }));
  });

  it('still fails when reasoning parts stop for 60 seconds', async () => {
    streamText.mockResolvedValue({
      fullStream: (async function* () {
        yield { type: 'start-step' };
        await new Promise((resolve) => setTimeout(resolve, 61_000));
        yield { type: 'reasoning-delta', text: 'hmm' };
      })(),
      finishReason: Promise.resolve('stop'),
      usage: Promise.resolve({ completionTokens: 7, totalTokens: 7 }),
    });
    const assertion = expect(analyzeRichGraph('make a process')).rejects.toThrow(
      'The provider stopped responding for 60 seconds. Please retry.',
    );
    await vi.advanceTimersByTimeAsync(130_000);
    await assertion;
  });

  it('caps a steady stream at 5 minutes', async () => {
    streamText.mockResolvedValue(slowResult(Array<string>(6).fill('x'), 55_000));
    const pending = analyzeRichGraph('make a process');
    const assertion = expect(pending).rejects.toThrow(
      'The request took longer than 5 minutes. Generate the main flow first, then add details in follow-up prompts.',
    );
    await vi.advanceTimersByTimeAsync(340_000);
    await assertion;
  });
});

describe('provider errors', () => {
  it('surfaces the error streamText reports instead of "No output generated"', async () => {
    const authError = Object.assign(new Error('Authentication Fails'), { statusCode: 401 });
    streamText.mockImplementation(async (opts: { onError: (e: { error: unknown }) => void }) => {
      opts.onError({ error: authError });
      return {
        fullStream: (async function* () {})(),
        get usage() {
          return Promise.reject(new Error('No output generated. Check the stream for errors.'));
        },
      };
    });
    await expect(analyzeRichGraph('make a process')).rejects.toBe(authError);
    expect(streamText).toHaveBeenCalledTimes(1);
  });
});

describe('retry loop', () => {
  const failing = (error: Error) => async (opts: { onError: (e: { error: unknown }) => void }) => {
    opts.onError({ error });
    return {
      fullStream: (async function* () {})(),
      get usage() {
        return Promise.reject(new Error('No output generated.'));
      },
    };
  };
  const apiError = (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode });

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it.each([
    ['OpenAI insufficient_quota', 'You exceeded your current quota. insufficient_quota'],
    ['Gemini daily quota', 'RESOURCE_EXHAUSTED GenerateRequestsPerDayPerProjectPerModel-FreeTier'],
  ])('does not retry a 429 for %s', async (_name, message) => {
    const error = apiError(429, message);
    streamText.mockImplementation(failing(error));
    await expect(analyzeRichGraph('make a process')).rejects.toBe(error);
    expect(streamText).toHaveBeenCalledTimes(1);
  });

  it.each([
    [429, 'Rate limit reached for requests'],
    [529, 'Overloaded'],
  ])('retries a %i that clears on its own', async (statusCode, message) => {
    streamText
      .mockImplementationOnce(failing(apiError(statusCode, message)))
      .mockResolvedValueOnce(result(validGraph));
    const pending = analyzeRichGraph('make a process');
    await vi.runAllTimersAsync();
    await expect(pending).resolves.toBeDefined();
    expect(streamText).toHaveBeenCalledTimes(2);
  });
});

describe('retry messages and diagnostics', () => {
  const retryMessages = () => streamText.mock.calls[1][0].messages as { role: string; content: string }[];

  it('drops the assistant turn when the first reply was empty', async () => {
    streamText.mockResolvedValueOnce(result('')).mockResolvedValueOnce(result(validGraph));
    await analyzeRichGraph('make a process');
    expect(retryMessages().map((m) => m.role)).toEqual(['user', 'user']);
  });

  it('keeps the assistant turn when the first reply had text', async () => {
    streamText.mockResolvedValueOnce(result('not json at all')).mockResolvedValueOnce(result(validGraph));
    await analyzeRichGraph('make a process');
    expect(retryMessages().map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
  });

  it('drops the assistant turn when a truncated reply was empty', async () => {
    streamText.mockResolvedValueOnce(result('', 'length')).mockResolvedValueOnce(result(validGraph));
    await analyzeRichGraph('make a process');
    expect(retryMessages().map((m) => m.role)).toEqual(['user', 'user']);
  });

  it('names the provider and model in the retry diagnostics', async () => {
    streamText
      .mockResolvedValueOnce(result('{"version":1,"description":"cut', 'length', 100))
      .mockResolvedValueOnce(result('not json at all'))
      .mockResolvedValueOnce(result(validGraph));
    await analyzeRichGraph('make a process', 'gpt-test');
    expect(recordDiagnostic).toHaveBeenCalledWith('warn', 'Truncation retry', expect.stringMatching(/^openai gpt-test: /));
    expect(recordDiagnostic).toHaveBeenCalledWith('warn', 'Schema retry', expect.stringMatching(/^openai gpt-test: /));
  });
});

describe('truncation', () => {
  it('explains a second truncated response', async () => {
    streamText.mockResolvedValue(result('{"version":1,"description":"cut', 'length', 100));
    await expect(analyzeRichGraph('make a process')).rejects.toThrow(
      'This process is too large to generate in one go. Generate the main flow first, then add details in follow-up prompts.',
    );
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
