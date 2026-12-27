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
  hasProcessSubject,
  isConcreteRequest,
  outlineNewDiagram,
  proposeGraphOps,
  repairRichGraph,
} from './llmTransport';
import { getAdapter } from './providers';
import { resetJsonModeRejections } from './providers/jsonMode';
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
  resetJsonModeRejections();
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
    ['subject', () => hasProcessSubject('p')],
    ['concrete', () => isConcreteRequest('p')],
  ];
  it.each(jsonCalls)('is on for the %s call', async (_name, run) => {
    streamText.mockResolvedValue(result(validGraph));
    await run();
    await expect(callAt(0).output?.responseFormat).resolves.toEqual({ type: 'json' });
    // OpenAI JSON mode needs the word in the messages actually sent.
    expect((callAt(0) as { system: string }).system).toMatch(/json/i);
  });

  it('skips JSON mode up front for Gemma models, which Gemini rejects it for', async () => {
    useProvider('gemini');
    streamText.mockResolvedValue(result(validGraph));
    await analyzeRichGraph('make a process', 'gemma-3-27b-it');
    expect(callAt(0).output).toBeUndefined();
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

describe('outlineNewDiagram', () => {
  const phases = ['Plan', 'Permit', 'Build', 'Test'];

  it('reads the phases and decisions in JSON mode, dropping what is too long or incomplete', async () => {
    useProvider('deepseek');
    const decisions = [{ question: 'Permit granted?', onNo: 'close' }, { question: 'No outcome?' }];
    streamText.mockResolvedValue(result(JSON.stringify({ phases: [...phases, 'x'.repeat(121)], decisions })));

    await expect(outlineNewDiagram('draw RFS')).resolves.toEqual({ phases, decisions: [decisions[0]] });
    await expect(callAt(0).output?.responseFormat).resolves.toEqual({ type: 'json' });
  });

  it('is null for fewer than 4 phases, an unreadable reply or a failed call', async () => {
    streamText.mockResolvedValueOnce(result('{"phases":[]}')).mockResolvedValueOnce(result('nope'));
    await expect(outlineNewDiagram('p')).resolves.toBeNull();
    await expect(outlineNewDiagram('p')).resolves.toBeNull();
    streamText.mockImplementationOnce(failWith(new Error('boom')));
    await expect(outlineNewDiagram('p')).resolves.toBeNull();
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

  it.each([
    'JSON mode is not enabled for models/gemma-3-27b-it',
    'JSON mode is not supported by this model',
    'JSON output is not supported for this model',
    'JSON response format is not supported',
  ])('falls back on "%s", which does not name the option', async (message) => {
    streamText
      .mockImplementationOnce(failWith(Object.assign(new Error(message), { statusCode: 400 })))
      .mockResolvedValueOnce(result(validGraph));
    await analyzeRichGraph('make a process');
    expect(streamText).toHaveBeenCalledTimes(2);
    expect(callAt(1).output).toBeUndefined();
  });

  it('does not fall back once text has streamed', async () => {
    streamText.mockImplementationOnce(async (opts: { onError: (e: { error: unknown }) => void }) => ({
      fullStream: (async function* () {
        yield { type: 'text-delta', text: '{"version":' };
        opts.onError({ error: unsupported });
      })(),
      get usage() {
        return Promise.reject(new Error('No output generated.'));
      },
    }));
    await expect(analyzeRichGraph('make a process')).rejects.toBe(unsupported);
    expect(streamText).toHaveBeenCalledTimes(1);
    expect(recordDiagnostic).not.toHaveBeenCalledWith('info', 'JSON mode unsupported', expect.anything());
  });

  it('remembers the rejection for that model, so later calls skip JSON mode and the diagnostic', async () => {
    streamText.mockImplementationOnce(failWith(unsupported)).mockImplementation(async () => result(validGraph));
    await analyzeRichGraph('first');
    expect(streamText).toHaveBeenCalledTimes(2);
    await analyzeRichGraph('second');
    expect(streamText).toHaveBeenCalledTimes(3);
    expect(callAt(2).output).toBeUndefined();
    expect(recordDiagnostic.mock.calls.filter(([, message]) => message === 'JSON mode unsupported')).toHaveLength(1);
  });

  it('still tries JSON mode for another model of the same provider', async () => {
    streamText.mockImplementationOnce(failWith(unsupported)).mockImplementation(async () => result(validGraph));
    await analyzeRichGraph('first');
    await analyzeRichGraph('second', 'gpt-4.1');
    expect(callAt(2).output).toBeDefined();
  });

  it('runs the schema retry in plain text, so an empty or unparseable JSON-mode reply is not repeated', async () => {
    streamText.mockResolvedValueOnce(result('not json at all')).mockResolvedValueOnce(result(validGraph));
    await analyzeRichGraph('make a process');
    expect(callAt(0).output).toBeDefined();
    expect(callAt(1).output).toBeUndefined();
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
    try {
      const pending = analyzeRichGraph('make a process');
      await vi.advanceTimersByTimeAsync(2_000);
      await expect(pending).resolves.toMatchObject({ elements: [{ id: 'S' }] });
    } finally {
      vi.useRealTimers();
    }
    expect(streamText).toHaveBeenCalledTimes(3);
  });
});

describe('JSON mode rejection persistence', () => {
  const KEY = 'bpmn-studio.jsonModeRejected.v1';

  beforeEach(() => {
    localStorage.removeItem(KEY);
  });

  it('survives a module reload', async () => {
    const first = await import('./providers/jsonMode');
    first.rememberJsonModeRejection('openai', 'm1');
    vi.resetModules();
    const second = await import('./providers/jsonMode');
    expect(second.jsonModeAvailable('openai', 'openai', 'm1')).toBe(false);
    expect(second.jsonModeAvailable('openai', 'openai', 'm2')).toBe(true);
    second.resetJsonModeRejections();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it.each(['not json', '{"a":1}', '[1,2]'])('ignores corrupt storage %s', async (raw) => {
    localStorage.setItem(KEY, raw);
    vi.resetModules();
    const mod = await import('./providers/jsonMode');
    expect(mod.jsonModeAvailable('openai', 'openai', 'm1')).toBe(true);
    mod.rememberJsonModeRejection('openai', 'm1');
    expect(mod.jsonModeAvailable('openai', 'openai', 'm1')).toBe(false);
  });

  it('keeps at most 50 entries', async () => {
    vi.resetModules();
    const mod = await import('./providers/jsonMode');
    for (let i = 0; i < 60; i++) mod.rememberJsonModeRejection('openai', `m${i}`);
    expect((JSON.parse(localStorage.getItem(KEY)!) as string[]).length).toBe(50);
  });
});

describe('hasProcessSubject', () => {
  it.each([
    ['{"hasSubject":false}', false],
    ['{"hasSubject":true}', true],
    ['```json\n{"hasSubject":false}\n```', false],
    ['not json at all', true],
    ['{"other":1}', true],
  ])('reads %s as %s', async (reply, expected) => {
    streamText.mockResolvedValue(result(reply));
    expect(await hasProcessSubject('bikinin yang bagus')).toBe(expected);
  });

  it('treats a failed call as a subject, so a diagram is never blocked', async () => {
    streamText.mockRejectedValue(new Error('network down'));
    expect(await hasProcessSubject('bikinin yang bagus')).toBe(true);
  });

  it('treats an abort as a subject', async () => {
    const controller = new AbortController();
    controller.abort();
    streamText.mockRejectedValue(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    expect(await hasProcessSubject('bikinin yang bagus', undefined, { signal: controller.signal })).toBe(true);
  });
});

describe('isConcreteRequest', () => {
  it.each([
    ['{"concrete":false}', false],
    ['{"concrete":true}', true],
    ['```json\n{"concrete":false}\n```', false],
    ['not json at all', true],
    ['{"other":1}', true],
  ])('reads %s as %s', async (reply, expected) => {
    streamText.mockResolvedValue(result(reply));
    expect(await isConcreteRequest('bagusin dong')).toBe(expected);
  });

  it('treats a failed call as concrete, so an edit is never blocked', async () => {
    streamText.mockRejectedValue(new Error('network down'));
    expect(await isConcreteRequest('bagusin dong')).toBe(true);
  });

  it('treats an abort as concrete', async () => {
    const controller = new AbortController();
    controller.abort();
    streamText.mockRejectedValue(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    expect(await isConcreteRequest('bagusin dong', undefined, { signal: controller.signal })).toBe(true);
  });

  it('sends the history lines with the request', async () => {
    streamText.mockResolvedValue(result('{"concrete":true}'));
    await isConcreteRequest('ya', undefined, { history: ['assistant: add approval?'] });
    expect(JSON.stringify(streamText.mock.calls.at(-1))).toContain('assistant: add approval?');
  });
});
