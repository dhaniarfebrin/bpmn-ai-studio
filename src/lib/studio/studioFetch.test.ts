import { describe, expect, it, vi } from 'vitest';
import { newStudioMessageId } from './messageId';
import { createStudioFetch, StudioSignedOutError } from './studioFetch';

function fakeFetch() {
  return vi.fn(async (...args: Parameters<typeof fetch>) => {
    void args;
    return new Response('{}');
  });
}

describe('createStudioFetch', () => {
  it('sends only the Firebase token, the message id and thinking off', async () => {
    const inner = fakeFetch();
    const f = createStudioFetch(async () => 'firebase-token', inner as unknown as typeof fetch);
    await f('https://api.test/v1/ai/chat/completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer studio', 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'deepseek-flash', messages: [] }),
    });
    const init = inner.mock.calls[0][1]!;
    const headers = new Headers(init.headers);
    expect(headers.get('Authorization')).toBe('Bearer firebase-token');
    expect(headers.get('X-Studio-Message')).toMatch(/^[0-9a-f-]{36}$/);
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body.thinking).toEqual({ type: 'disabled' });
    expect(JSON.stringify([...headers.entries()]) + String(init.body)).not.toMatch(/api[-_]?key|studio"/i);
  });

  it('throws a 401 error when signed out and sends nothing', async () => {
    const inner = fakeFetch();
    const f = createStudioFetch(async () => null, inner as unknown as typeof fetch);
    await expect(f('https://api.test/x', { method: 'POST', body: '{}' })).rejects.toBeInstanceOf(StudioSignedOutError);
    expect(inner).not.toHaveBeenCalled();
  });

  it('uses the given id for every call of a message and a fresh id when none is given', async () => {
    const inner = fakeFetch();
    const idOf = (n: number) => new Headers(inner.mock.calls[n][1]!.headers).get('X-Studio-Message');
    const chat = createStudioFetch(async () => 't', inner as unknown as typeof fetch, 'chat-message-id');
    const other = createStudioFetch(async () => 't', inner as unknown as typeof fetch);
    await Promise.all([chat('u', { body: '{}' }), other('u', { body: '{}' }), chat('u', { body: '{}' }), other('u', { body: '{}' })]);
    expect(idOf(0)).toBe('chat-message-id');
    expect(idOf(2)).toBe('chat-message-id');
    expect(idOf(1)).not.toBe('chat-message-id');
    expect(idOf(1)).not.toBe(idOf(3));
  });
});

describe('newStudioMessageId', () => {
  it('returns a fresh uuid each time', () => {
    const a = newStudioMessageId();
    expect(a).toMatch(/^[0-9a-f-]{36}$/);
    expect(newStudioMessageId()).not.toBe(a);
  });
});
