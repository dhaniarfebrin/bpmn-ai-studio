import { describe, expect, it } from 'vitest';
import { errorStatus, friendlyProviderError } from './providerErrors';

const P = 'Acme';
const withStatus = (statusCode: number) => Object.assign(new Error('raw'), { statusCode });

describe('errorStatus', () => {
  it('reads statusCode, status and nested causes', () => {
    expect(errorStatus({ statusCode: 401 })).toBe(401);
    expect(errorStatus({ status: 429 })).toBe(429);
    expect(errorStatus({ cause: { statusCode: 503 } })).toBe(503);
    expect(errorStatus({ lastError: { status: 500 } })).toBe(500);
    expect(errorStatus(new Error('x'))).toBeUndefined();
  });
});

describe('friendlyProviderError', () => {
  it.each([401, 403])('maps %i to a key message', (status) => {
    expect(friendlyProviderError(withStatus(status), P)).toBe(
      'Acme rejected the API key. Check it in Settings.',
    );
  });

  it('maps 402', () => {
    expect(friendlyProviderError(withStatus(402), P)).toBe(
      'Acme reports an insufficient balance. Top up your account, then retry.',
    );
  });

  it('maps 429', () => {
    expect(friendlyProviderError(withStatus(429), P)).toBe(
      'Acme is limiting requests right now. Wait a minute, then retry.',
    );
  });

  it('maps 404', () => {
    expect(friendlyProviderError(withStatus(404), P)).toBe(
      'The selected model is not available for this key. Choose another model.',
    );
  });

  it.each([500, 502, 503])('maps %i', (status) => {
    expect(friendlyProviderError(withStatus(status), P)).toBe(
      'Acme is having problems. Retry in a few minutes.',
    );
  });

  it('maps a fetch TypeError without a status', () => {
    expect(friendlyProviderError(new TypeError('Failed to fetch'), P)).toBe(
      'Could not reach Acme. Check your internet connection or the router URL.',
    );
  });

  it('keeps the original message otherwise', () => {
    expect(friendlyProviderError(withStatus(400), P)).toBe('raw');
    expect(friendlyProviderError(new Error('boom'), P)).toBe('boom');
    expect(friendlyProviderError(new TypeError('bad thing'), P)).toBe('bad thing');
    expect(friendlyProviderError('plain', P)).toBe('plain');
  });
});
