import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchAvailableModels, testProviderConnection } from './providerModels';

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

  it('returns an error string on a 401 response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('', { status: 401, statusText: 'Unauthorized' })),
    );

    const result = await testProviderConnection('openai', 'bad-key');

    expect(result.ok).toBe(false);
    expect(result.ok === false && result.error).toMatch(/Unauthorized/);
  });

  it('returns an error string on a network failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    const result = await testProviderConnection('openai', 'key');

    expect(result.ok).toBe(false);
    expect(result.ok === false && result.error).toMatch(/Failed to fetch/);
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
