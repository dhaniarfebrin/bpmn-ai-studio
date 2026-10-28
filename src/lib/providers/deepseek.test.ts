import { afterEach, describe, expect, it, vi } from 'vitest';
import { streamText } from 'ai';
import { buildModelInstance } from './buildModelInstance';
import { jsonOutput } from './jsonMode';
import { getAdapter } from './index';

// Real SDK, stubbed global fetch: proves what DeepSeek actually receives.
async function send(model: string, provider: 'deepseek' | 'router' = 'deepseek') {
  let url = '';
  let body: Record<string, unknown> = {};
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown, init?: RequestInit) => {
      url = String(input);
      body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response('{"error":{"message":"stop"}}', { status: 400, headers: { 'content-type': 'application/json' } });
    }),
  );
  const result = streamText({
    model: await buildModelInstance(provider, 'k', model, 'https://router.test/v1'),
    prompt: 'Reply in JSON.',
    output: jsonOutput,
    onError: () => undefined,
  });
  for await (const part of result.fullStream) void part;
  return { url, body };
}

afterEach(() => vi.unstubAllGlobals());

describe('DeepSeek models', () => {
  it('defaults to deepseek-flash', () => {
    expect(getAdapter('deepseek').defaultModel).toBe('deepseek-flash');
  });

  it('turns thinking off for deepseek-flash and keeps the rest of the request', async () => {
    const { url, body } = await send('deepseek-flash');
    expect(url).toBe('https://api.deepseek.com/v1/chat/completions');
    expect(body.thinking).toEqual({ type: 'disabled' });
    expect(body.model).toBe('deepseek-flash');
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.stream).toBe(true);
  });

  it('turns thinking off for deepseek-v4-pro too', async () => {
    const { body } = await send('deepseek-v4-pro');
    expect(body.model).toBe('deepseek-v4-pro');
    expect(body.thinking).toEqual({ type: 'disabled' });
  });

  it('does not touch a custom router that serves a model with the same name', async () => {
    const { url, body } = await send('deepseek-flash', 'router');
    expect(url).toBe('https://router.test/v1/chat/completions');
    expect(body).not.toHaveProperty('thinking');
  });
});
