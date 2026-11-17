import { afterEach, describe, expect, it, vi } from 'vitest';
import { streamText } from 'ai';
import { buildModelInstance } from './buildModelInstance';
import { getAdapter, getProviderDisplayName, getProviderList } from './index';
import { setStudioSource } from '../studio/studioFetch';

afterEach(() => {
  vi.unstubAllGlobals();
  setStudioSource(null);
});

describe('studio provider', () => {
  it('is registered but not offered in the key pickers', () => {
    expect(getAdapter('studio')).toMatchObject({ name: 'Studio', defaultModel: 'deepseek-flash', maxOutputTokens: 8192, jsonMode: 'openai' });
    expect(getProviderList().map((p) => p.id)).not.toContain('studio');
    expect(getProviderDisplayName('studio')).toBe('Studio');
  });

  it('needs the cloud sign-in source', async () => {
    await expect(buildModelInstance('studio', '', 'deepseek-flash')).rejects.toThrow(/cloud/i);
  });

  it('calls the API proxy with the Firebase token and no key', async () => {
    let url = '';
    let headers = new Headers();
    let body: Record<string, unknown> = {};
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown, init?: RequestInit) => {
        url = String(input);
        headers = new Headers(init?.headers);
        body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response('{"error":"quota_exceeded"}', { status: 429, headers: { 'content-type': 'application/json' } });
      }),
    );
    setStudioSource({ apiUrl: 'https://api.test', getToken: async () => 'firebase-token' });
    const result = streamText({
      model: await buildModelInstance('studio', '', 'deepseek-flash'),
      prompt: 'hi',
      onError: () => undefined,
      maxRetries: 0,
    });
    for await (const part of result.fullStream) void part;
    expect(url).toBe('https://api.test/v1/ai/chat/completions');
    expect(headers.get('Authorization')).toBe('Bearer firebase-token');
    expect(headers.get('X-Studio-Message')).toBeTruthy();
    expect(body.model).toBe('deepseek-flash');
    expect(body.thinking).toEqual({ type: 'disabled' });
  });
});
