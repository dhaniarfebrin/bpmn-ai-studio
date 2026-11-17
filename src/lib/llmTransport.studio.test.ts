import { beforeEach, describe, expect, it, vi } from 'vitest';

const streamText = vi.hoisted(() => vi.fn());

vi.mock('ai', () => ({ streamText }));
vi.mock('./diagnostics', () => ({ recordDiagnostic: vi.fn() }));
const buildModelInstance = vi.hoisted(() => vi.fn<(...args: unknown[]) => Promise<object>>(async () => ({})));
vi.mock('@/lib/providers/buildModelInstance', () => ({ buildModelInstance }));

import {
  analyzeRichGraph,
  determineIntent,
  explainRichGraph,
  hasProcessSubject,
  interviewQuestion,
  isConcreteRequest,
  proposeGraphOps,
  routeModelRequest,
  streamLLMResponse,
} from './llmTransport';
import { useAppStore } from '@/store/useAppStore';

const drain = async () => {
  for await (const event of streamLLMResponse([{ role: 'user', content: 'hi' }], 'sys')) void event;
};

const limitError = (statusCode: number, code: string) =>
  Object.assign(new Error('raw'), { statusCode, responseBody: JSON.stringify({ error: code }) });

beforeEach(() => {
  streamText.mockReset();
  buildModelInstance.mockClear();
  useAppStore.setState({ provider: 'studio', apiKey: '', isConfigured: true });
});

describe('streamLLMResponse with Studio', () => {
  it('needs no API key', async () => {
    streamText.mockResolvedValue({
      fullStream: (async function* () {
        yield { type: 'text-delta', text: 'ok' };
      })(),
      finishReason: Promise.resolve('stop'),
      usage: Promise.resolve({}),
    });
    await expect(drain()).resolves.toBeUndefined();
  });

  it('hands an explicit message id to the model instance, and a fresh one when none is given', async () => {
    streamText.mockImplementation(async () => ({
      fullStream: (async function* () {
        yield { type: 'text-delta', text: 'ok' };
      })(),
      finishReason: Promise.resolve('stop'),
      usage: Promise.resolve({}),
    }));
    const run = async (studioMessageId?: string) => {
      for await (const event of streamLLMResponse([{ role: 'user', content: 'hi' }], 'sys', undefined, { studioMessageId })) void event;
    };
    await Promise.all([run('chat-id'), run(), run('chat-id'), run()]);
    const ids = buildModelInstance.mock.calls.map((c) => c[4]);
    expect(ids[0]).toBe('chat-id');
    expect(ids[2]).toBe('chat-id');
    expect(ids[1]).toMatch(/^[0-9a-f-]{36}$/);
    expect(ids[3]).toMatch(/^[0-9a-f-]{36}$/);
    expect(ids[1]).not.toBe(ids[3]);
  });

  it('still asks for a key on another provider', async () => {
    useAppStore.setState({ provider: 'openai', apiKey: '' });
    await expect(drain()).rejects.toThrow(/API Key is required/);
    expect(streamText).not.toHaveBeenCalled();
  });

  it.each([
    [429, 'quota_exceeded'],
    [429, 'message_call_cap'],
    [503, 'budget_exhausted'],
  ])('never retries %i %s', async (status, code) => {
    streamText.mockRejectedValue(limitError(status, code));
    await expect(drain()).rejects.toThrow();
    expect(streamText).toHaveBeenCalledTimes(1);
  });

  it('still retries a plain 503', async () => {
    vi.useFakeTimers();
    streamText.mockRejectedValue(Object.assign(new Error('down'), { statusCode: 503 }));
    const run = drain().catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(2000);
    await run;
    vi.useRealTimers();
    expect(streamText).toHaveBeenCalledTimes(2);
  });

  describe('the message id', () => {
    const reply = (text: string, finishReason = 'stop') => ({
      fullStream: (async function* () {
        yield { type: 'text-delta', text };
      })(),
      finishReason: Promise.resolve(finishReason),
      usage: Promise.resolve({}),
    });
    const ids = () => buildModelInstance.mock.calls.map((c) => c[4]);
    const route = { workspaceOpen: false, decisionNames: [] };

    it('reaches the provider fetch from every chat transport call', async () => {
      streamText.mockImplementation(async () => reply('{}'));
      const o = { studioMessageId: 'X-chat-id' };
      await determineIntent('p', null, undefined, o);
      await hasProcessSubject('p', undefined, o);
      await interviewQuestion('slot', 'digest', 'answer', undefined, o);
      await isConcreteRequest('p', undefined, o);
      await routeModelRequest('p', null, route, undefined, o);
      await explainRichGraph(null, 'q', undefined, o);
      await proposeGraphOps({ elements: [] } as never, 'p', undefined, o).catch(() => undefined);
      await analyzeRichGraph('p', undefined, o).catch(() => undefined);
      expect(ids().length).toBeGreaterThanOrEqual(8);
      expect(new Set(ids())).toEqual(new Set(['X-chat-id']));
    });

    it('is kept through the truncation retry and the schema retry', async () => {
      streamText
        .mockImplementationOnce(async () => reply('{"elements":', 'length'))
        .mockImplementation(async () => reply('not json'));
      await expect(analyzeRichGraph('p', undefined, { studioMessageId: 'X-chat-id' })).rejects.toThrow();
      expect(streamText).toHaveBeenCalledTimes(3);
      expect(ids()).toEqual(['X-chat-id', 'X-chat-id', 'X-chat-id']);
    });

    it('is created once when the caller gives none, so retries of one call share it', async () => {
      streamText
        .mockImplementationOnce(async () => reply('{"elements":', 'length'))
        .mockImplementation(async () => reply('not json'));
      await expect(analyzeRichGraph('p')).rejects.toThrow();
      expect(ids()).toHaveLength(3);
      expect(new Set(ids()).size).toBe(1);
      expect(ids()[0]).toMatch(/^[0-9a-f-]{36}$/);
    });
  });
});
