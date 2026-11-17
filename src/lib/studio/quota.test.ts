import { describe, expect, it, vi } from 'vitest';
import { fetchStudioQuota } from './quota';

const source = { apiUrl: 'https://api.test', getToken: async () => 'tok' };

describe('fetchStudioQuota', () => {
  it('reads the server counter with the Firebase token', async () => {
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ limit: 20, used: 3, remaining: 17 })));
    expect(await fetchStudioQuota(source, fetchFn as unknown as typeof fetch)).toEqual({ limit: 20, used: 3, remaining: 17 });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.test/v1/ai/quota');
    expect(init.headers).toEqual({ Authorization: 'Bearer tok' });
  });

  it('returns null on an error status, a bad shape, a network failure or no token', async () => {
    const bad = (res: () => Response | Promise<Response>) => fetchStudioQuota(source, (async () => res()) as unknown as typeof fetch);
    expect(await bad(() => new Response('{}', { status: 503 }))).toBeNull();
    expect(await bad(() => new Response('{"limit":"x"}'))).toBeNull();
    expect(await bad(() => { throw new TypeError('Failed to fetch'); })).toBeNull();
    expect(await fetchStudioQuota({ ...source, getToken: async () => null })).toBeNull();
  });
});
