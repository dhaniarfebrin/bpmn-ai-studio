import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { analyzeRichGraph } from './llmTransport';
import type { ProviderId } from './providers';
import { useAppStore } from '@/store/useAppStore';

// Real AI SDK and real provider packages, fake fetch: the first reply is empty, and the assertion is on the body
// of the retry request the provider receives.
let bodies: Record<string, unknown>[] = [];

const sse = (events: string[]) =>
  new Response(events.join('\n\n') + '\n\n', { status: 200, headers: { 'content-type': 'text/event-stream' } });

const emptyReply: Record<string, () => Response> = {
  anthropic: () =>
    sse([
      `event: message_start\ndata: ${JSON.stringify({ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } })}`,
      `event: message_delta\ndata: ${JSON.stringify({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } })}`,
      `event: message_stop\ndata: ${JSON.stringify({ type: 'message_stop' })}`,
    ]),
  gemini: () =>
    sse([
      `data: ${JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { role: 'model', parts: [] } }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 0, totalTokenCount: 1 } })}`,
    ]),
};

function useProvider(provider: ProviderId) {
  useAppStore.setState({ provider, apiKey: 'test-key', isConfigured: true, routerBaseUrl: '' });
}

beforeEach(() => {
  bodies = [];
});
afterEach(() => vi.unstubAllGlobals());

describe('schema retry after an empty reply', () => {
  it.each(['anthropic', 'gemini'] as const)('sends %s no empty assistant turn', async (provider) => {
    useProvider(provider);
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: unknown, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        calls++;
        return calls === 1
          ? emptyReply[provider]()
          : new Response('{"error":{"message":"stop"}}', { status: 400, headers: { 'content-type': 'application/json' } });
      }),
    );
    await analyzeRichGraph('make a process').catch(() => undefined);

    expect(bodies).toHaveLength(2);
    const turns = (bodies[1].messages ?? bodies[1].contents) as { role: string; content?: unknown; parts?: unknown[] }[];
    expect(turns.map((turn) => turn.role)).not.toContain('assistant');
    expect(turns.map((turn) => turn.role)).not.toContain('model');
    expect(JSON.stringify(turns)).not.toContain('"text":""');
  });
});
