import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  deepseekModelPresets,
  fallbackModels,
  fetchAvailableModels,
  migrateDeepseekModels,
  testProviderConnection,
} from './providerModels';

afterEach(() => {
  vi.unstubAllGlobals();
});

function jsonResponse(body: unknown, init: ResponseInit = { status: 200 }): Response {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: { 'content-type': 'application/json' },
  });
}

describe('providerModels', () => {
  it('sends the browser-access header when fetching Anthropic models', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: [{ id: 'claude-test', display_name: 'Claude Test' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const models = await fetchAvailableModels('anthropic', 'key');

    expect(models).toEqual([{ id: 'claude-test', label: 'Claude Test', description: undefined }]);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.anthropic.com/v1/models',
      expect.objectContaining({
        headers: expect.objectContaining({
          'x-api-key': 'key',
          'anthropic-dangerous-direct-browser-access': 'true',
        }),
      }),
    );
  });
});

describe('testProviderConnection', () => {
  it('returns ok on a 200 response', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ data: [{ id: 'gpt-4o', owned_by: 'openai' }] }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(testProviderConnection('openai', 'key')).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.openai.com/v1/models',
      expect.objectContaining({ headers: { Authorization: 'Bearer key' } }),
    );
  });

  it.each([
    ['openai', 'OpenAI'],
    ['anthropic', 'Anthropic (Claude)'],
    ['gemini', 'Google Gemini'],
    ['deepseek', 'DeepSeek'],
  ] as const)('explains a 401 from %s', async (provider, name) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('', { status: 401, statusText: 'Unauthorized' })),
    );

    await expect(testProviderConnection(provider, 'bad-key')).resolves.toEqual({
      ok: false,
      error: `${name} rejected the API key. Check it in Settings.`,
    });
  });

  it('explains a 401 from the router', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('', { status: 401, statusText: 'Unauthorized' })),
    );

    await expect(testProviderConnection('router', 'bad', 'https://proxy.example.com/v1')).resolves.toEqual({
      ok: false,
      error: 'Custom Router rejected the API key. Check it in Settings.',
    });
  });

  it('explains a network failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    await expect(testProviderConnection('openai', 'key')).resolves.toEqual({
      ok: false,
      error: 'Could not reach OpenAI. Check your internet connection or the router URL.',
    });
  });

  it('sends the browser-access header to Anthropic', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ data: [{ id: 'claude-test', display_name: 'Claude' }] }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(testProviderConnection('anthropic', 'key')).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.anthropic.com/v1/models',
      expect.objectContaining({
        headers: expect.objectContaining({
          'anthropic-dangerous-direct-browser-access': 'true',
        }),
      }),
    );
  });

  it('checks the router models endpoint with the base URL', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ data: [] }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(testProviderConnection('router', 'key', 'https://proxy.example.com/v1/')).resolves.toEqual({
      ok: true,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://proxy.example.com/v1/models',
      expect.objectContaining({ headers: { Authorization: 'Bearer key' } }),
    );
  });

  it('requires a key without calling the network', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(testProviderConnection('openai', '  ')).resolves.toEqual({
      ok: false,
      error: 'API Key is required',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('deepseekModelPresets', () => {
  it('offers the two current models, Flash first', () => {
    expect(deepseekModelPresets).toEqual([
      { id: 'deepseek-flash', label: 'DeepSeek Flash', description: 'Fast, low cost' },
      { id: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro', description: 'Slower, stronger' },
    ]);
    expect(fallbackModels.deepseek).toBe(deepseekModelPresets);
  });
});

describe('migrateDeepseekModels', () => {
  const ids = (list: Parameters<typeof migrateDeepseekModels>[0]) => migrateDeepseekModels(list).map((m) => m.id);

  it('maps the retired ids to their replacements and drops duplicates', () => {
    expect(ids([{ id: 'deepseek-reasoner', label: 'x' }, { id: 'deepseek-chat', label: 'y' }])).toEqual([
      'deepseek-v4-pro',
      'deepseek-flash',
    ]);
    expect(ids([{ id: 'deepseek-chat', label: 'y' }, { id: 'deepseek-flash', label: 'z' }])).toEqual(['deepseek-flash']);
  });

  it('keeps unrelated models untouched', () => {
    const list = [{ id: 'other', label: 'Other' }];
    expect(migrateDeepseekModels(list)).toEqual(list);
  });
});
