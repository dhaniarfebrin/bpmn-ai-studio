import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderCorpus, renderResults } from '../../eval/precision';
import { healthOf, resultBase, type Reply } from '../../eval/runLog';

// Key-free tests for the live-eval run log (eval/runLog.ts): no provider is called.

const replies = vi.hoisted(() => ({ list: [] as Reply[] }));
vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ai')>();
  const { tapStreamText: tap } = await import('../../eval/runLog');
  return { ...actual, streamText: tap(actual.streamText, replies.list) };
});

import { streamLLMResponse } from './llmTransport';
import { useAppStore } from '@/store/useAppStore';

const chunk = (delta: object, finish: string | null = null) =>
  `data: ${JSON.stringify({ id: '1', object: 'chat.completion.chunk', created: 1, model: 'x', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;

afterEach(() => {
  vi.unstubAllGlobals();
  replies.list.length = 0;
});

describe('tapStreamText', () => {
  it('records the raw text and finish reason without changing what the transport yields', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(chunk({ role: 'assistant', content: '{"a"' }) + chunk({ content: ':1}' }) + chunk({}, 'length') + 'data: [DONE]\n\n', {
            status: 200,
            headers: { 'content-type': 'text/event-stream' },
          }),
      ),
    );
    useAppStore.setState({ provider: 'deepseek', apiKey: 'test-key', isConfigured: true, routerBaseUrl: '' });

    const events = [];
    for await (const event of streamLLMResponse([{ role: 'user', content: 'hi' }], 'Reply with JSON.', undefined, { json: true })) {
      events.push(event);
    }

    expect(events.filter((e) => e.type === 'text_delta').map((e) => e.text).join('')).toBe('{"a":1}');
    expect(events.at(-1)).toMatchObject({ type: 'finish', finishReason: 'length' });
    expect(replies.list).toEqual([{ json: true, text: '{"a":1}', finishReason: 'length' }]);
  });
});

describe('run files and health', () => {
  it('names a result by time and tag, so a rerun does not collide', () => {
    expect(resultBase('gemini-3.5-flash-lite', '-corpus')).toMatch(
      /results\/\d{4}-\d{2}-\d{2}-\d{6}-gemini-3\.5-flash-lite(-corpus)$/,
    );
  });

  it('counts finishReason length and calls', () => {
    const counts = { jsonUnsupported: 1, schemaRetries: 2, truncationRetries: 3 };
    const health = healthOf(counts, [
      { json: true, text: '', finishReason: 'length' },
      { json: true, text: 'x', finishReason: 'stop' },
    ]);
    expect(health).toEqual({ calls: 2, finishLength: 1, jsonUnsupported: 1, schemaRetries: 2, truncationRetries: 3 });
  });

  it('shows the provider, tag and health in both reports', () => {
    const head = { provider: 'gemini', model: 'm', date: 'd', tag: 'r1' };
    const health = { calls: 4, finishLength: 1, jsonUnsupported: 0, schemaRetries: 2, truncationRetries: 1 };
    for (const text of [renderCorpus(head, [], health), renderResults(head, [], health)]) {
      expect(text).toContain('gemini / m (d) [r1]');
      expect(text).toContain('4 provider calls, finishReason length 1, JSON mode unsupported 0, schema retry 2, truncation retry 1');
    }
    expect(renderCorpus({ ...head, tag: undefined }, [])).not.toContain('Health:');
  });
});
