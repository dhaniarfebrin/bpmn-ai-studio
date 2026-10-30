import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  deepseekModelPresets,
  fallbackModels,
  fetchAvailableModels,
  testProviderConnection,
} from './providerModels';
import { classifyModel, migrateRetiredModels } from './modelCatalog';
import { errorStatus } from './providerErrors';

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

    expect(models).toEqual([{ id: 'claude-test', label: 'Claude Test', description: undefined, vision: 'unknown' }]);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.anthropic.com/v1/models?limit=1000',
      expect.objectContaining({
        headers: expect.objectContaining({
          'x-api-key': 'key',
          'anthropic-dangerous-direct-browser-access': 'true',
        }),
      }),
    );
  });
});

describe('fetchAvailableModels for DeepSeek', () => {
  it.each([401, 403])('throws with the status when the key is rejected (%i)', async (status) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status, statusText: 'Unauthorized' })));

    const error = await fetchAvailableModels('deepseek', 'bad-key').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(/^Failed to fetch DeepSeek models: DeepSeek API error: /);
    expect(errorStatus(error)).toBe(status);
  });

  it('keeps the presets on a 5xx', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 500 })));
    await expect(fetchAvailableModels('deepseek', 'key')).resolves.toBe(deepseekModelPresets);
  });

  it('keeps the presets on a network failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(fetchAvailableModels('deepseek', 'key')).resolves.toBe(deepseekModelPresets);
  });

  it('keeps the presets on an empty list', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ data: [] })));
    await expect(fetchAvailableModels('deepseek', 'key')).resolves.toBe(deepseekModelPresets);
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
      'https://api.anthropic.com/v1/models?limit=1000',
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
      { id: 'deepseek-flash', label: 'DeepSeek Flash', description: 'Fast, low cost', vision: true },
      { id: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro', description: 'Slower, stronger', vision: false },
    ]);
    expect(fallbackModels.deepseek).toBe(deepseekModelPresets);
  });

  it('agrees with the id rules that classify a fetched list', () => {
    for (const { id, vision } of deepseekModelPresets) {
      expect(classifyModel('deepseek', { id }).vision).toBe(vision);
    }
    for (const provider of ['openai', 'anthropic', 'gemini'] as const) {
      for (const { id, vision } of fallbackModels[provider]) {
        expect(classifyModel(provider, { id })).toMatchObject({ chat: true, vision });
      }
    }
  });
});

describe('fallbackModels', () => {
  it('lists the active default of each fetchable provider first', () => {
    expect(fallbackModels.anthropic[0]?.id).toBe('claude-sonnet-5-5');
    expect(fallbackModels.openai[0]?.id).toBe('gpt-6-luna');
    expect(fallbackModels.gemini.map((m) => m.id)).toEqual(['gemini-3.5-flash-lite', 'gemini-3.8-flash']);
  });
});

describe('migrateRetiredModels', () => {
  const ids = (provider: Parameters<typeof migrateRetiredModels>[0], list: Array<{ id: string; label: string }>) =>
    migrateRetiredModels(provider, list).map((m) => m.id);

  it('maps the retired DeepSeek ids to their replacements and drops duplicates', () => {
    expect(
      ids('deepseek', [{ id: 'deepseek-reasoner', label: 'x' }, { id: 'deepseek-chat', label: 'y' }]),
    ).toEqual(['deepseek-v4-pro', 'deepseek-flash']);
    expect(ids('deepseek', [{ id: 'deepseek-chat', label: 'y' }, { id: 'deepseek-flash', label: 'z' }])).toEqual([
      'deepseek-flash',
    ]);
  });

  it('maps retired Anthropic ids, dated snapshots included, onto the current ones', () => {
    const list = [
      'claude-sonnet-4-5',
      'claude-sonnet-4-5-20250929',
      'claude-opus-4-1',
      'claude-opus-4-1-20250805',
      'claude-3-5-sonnet-20241022',
      'claude-3-haiku-20240307',
      'claude-3-opus-20240229',
      'claude-haiku-4-5',
    ].map((id) => ({ id, label: id }));
    expect(ids('anthropic', list)).toEqual([
      'claude-sonnet-5-5',
      'claude-opus-4-8',
      'claude-haiku-4-5',
    ]);
    expect(migrateRetiredModels('anthropic', list)[0]?.label).toBe('Claude Sonnet 5.5');
  });

  it('keeps unrelated and look-alike ids untouched', () => {
    const list = [
      { id: 'claude-sonnet-4-6', label: 'a' },
      { id: 'claude-opus-4-8', label: 'b' },
      { id: 'claude-sonnet-5-5', label: 'c' },
    ];
    expect(migrateRetiredModels('anthropic', list)).toEqual(list);
    const other = [{ id: 'other', label: 'Other' }];
    expect(migrateRetiredModels('deepseek', other)).toEqual(other);
    expect(migrateRetiredModels('openai', [{ id: 'deepseek-chat', label: 'x' }])).toEqual([
      { id: 'deepseek-chat', label: 'x' },
    ]);
  });
});
