import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { streamLLMResponse } from './llmTransport';
import { normalizeUsage } from './usage';
import * as skill from './skill';
import type { ProviderId } from './providers';
import { useAppStore } from '@/store/useAppStore';

// Real AI SDK and real provider packages, fake fetch: the assertions are on the request body the provider receives
// and on the usage the SDK hands back.
type Sent = { url: string; body: Record<string, unknown> };
let sent: Sent[] = [];

function stubFetch(respond: () => Response) {
  sent = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: unknown, init?: RequestInit) => {
      sent.push({ url: String(url), body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return respond();
    }),
  );
}

const rejected = () =>
  new Response('{"error":{"message":"stop"}}', { status: 400, headers: { 'content-type': 'application/json' } });
const sse = (text: string) => new Response(text, { status: 200, headers: { 'content-type': 'text/event-stream' } });

function useProvider(provider: ProviderId) {
  useAppStore.setState({ provider, apiKey: 'test-key', isConfigured: true, routerBaseUrl: 'http://router.test/v1' });
}

async function run(system: string, model?: string) {
  const events = [];
  try {
    for await (const event of streamLLMResponse([{ role: 'user', content: 'hi' }], system, model)) events.push(event);
  } catch {
    // The rejecting fetch ends the stream with an error; only the request matters.
  }
  return events;
}

const SYSTEM = skill.RICH_GRAPH_EDIT_PROMPT;

beforeEach(() => useProvider('anthropic'));
afterEach(() => vi.unstubAllGlobals());

describe('system prompt cache breakpoint', () => {
  it('marks the Anthropic system prompt with an ephemeral cache_control', async () => {
    stubFetch(rejected);
    await run(SYSTEM);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toContain('api.anthropic.com');
    expect(sent[0]!.body.system).toEqual([{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }]);
  });

  it('keeps the breakpoint on the system prompt only, not on the messages', async () => {
    stubFetch(rejected);
    await run(SYSTEM);
    expect(JSON.stringify(sent[0]!.body.messages)).not.toContain('cache_control');
  });

  it.each(['openai', 'gemini', 'deepseek', 'router'] as const)('sends no Anthropic cache option to %s', async (provider) => {
    useProvider(provider);
    stubFetch(rejected);
    await run(SYSTEM, 'some-model');
    expect(sent).toHaveLength(1);
    const raw = JSON.stringify(sent[0]!.body);
    expect(raw).toContain(SYSTEM.slice(0, 40));
    expect(raw).not.toMatch(/cache_control|cacheControl|cachedContent/);
  });
});

describe('system prompt stability', () => {
  const prompts = Object.entries(skill).filter(([, v]) => typeof v === 'string') as [string, string][];

  it('holds no date, time, id or interpolation placeholder, so the cached prefix never changes', () => {
    for (const [name, text] of prompts) {
      expect(text, name).not.toMatch(/\d{4}-\d{2}-\d{2}/);
      expect(text, name).not.toMatch(/undefined|\[object |\$\{/);
    }
  });

  it('is sent byte for byte the same on every call', async () => {
    stubFetch(rejected);
    await run(SYSTEM);
    await run(SYSTEM);
    expect(JSON.stringify(sent[0]!.body.system)).toBe(JSON.stringify(sent[1]!.body.system));
  });
});

describe('cached input in the usage the SDK returns', () => {
  const finishUsage = (events: Awaited<ReturnType<typeof run>>) => normalizeUsage(events.find((e) => e.type === 'finish')?.usage);

  it('reads Anthropic cache reads and writes, input counting both', async () => {
    const event = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
    stubFetch(() =>
      sse(
        event('message_start', {
          message: {
            id: 'msg_1',
            type: 'message',
            role: 'assistant',
            model: 'claude-sonnet-4-5',
            content: [],
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 20, cache_creation_input_tokens: 300, cache_read_input_tokens: 5000, output_tokens: 1 },
          },
        }) +
          event('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }) +
          event('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'hi' } }) +
          event('content_block_stop', { index: 0 }) +
          event('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 7 } }) +
          event('message_stop', {}),
      ),
    );
    expect(finishUsage(await run(SYSTEM))).toEqual({
      input: 5320,
      output: 7,
      total: 5327,
      cachedInput: 5000,
      cacheWrite: 300,
    });
  });

  const deepseekChunk = (usage: object) =>
    sse(
      `data: ${JSON.stringify({ id: '1', object: 'chat.completion.chunk', created: 1, model: 'deepseek-flash', choices: [{ index: 0, delta: { content: 'hi' }, finish_reason: null }] })}\n\n` +
        `data: ${JSON.stringify({ id: '1', object: 'chat.completion.chunk', created: 1, model: 'deepseek-flash', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage })}\n\n` +
        'data: [DONE]\n\n',
    );

  it('reads DeepSeek cache hits from prompt_tokens_details.cached_tokens', async () => {
    useProvider('deepseek');
    stubFetch(() =>
      deepseekChunk({
        prompt_tokens: 1000,
        completion_tokens: 50,
        total_tokens: 1050,
        prompt_cache_hit_tokens: 800,
        prompt_cache_miss_tokens: 200,
        prompt_tokens_details: { cached_tokens: 800 },
      }),
    );
    expect(finishUsage(await run(SYSTEM, 'deepseek-flash'))).toEqual({
      input: 1000,
      output: 50,
      total: 1050,
      cachedInput: 800,
    });
  });
});
