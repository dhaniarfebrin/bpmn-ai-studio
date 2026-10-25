import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchAvailableModels } from './providerModels';

afterEach(() => {
  vi.unstubAllGlobals();
});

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
