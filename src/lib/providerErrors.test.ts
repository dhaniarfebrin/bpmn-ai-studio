import { describe, expect, it } from 'vitest';
import { t } from '@/i18n';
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
      t('errors.keyRejected', { provider: P }),
    );
  });

  it('maps 402', () => {
    expect(friendlyProviderError(withStatus(402), P)).toBe(
      t('errors.insufficientBalance', { provider: P }),
    );
  });

  it('maps 429', () => {
    expect(friendlyProviderError(withStatus(429), P)).toBe(
      t('errors.rateLimited', { provider: P }),
    );
  });

  it('maps 404', () => {
    expect(friendlyProviderError(withStatus(404), P)).toBe(
      t('errors.modelUnavailable'),
    );
  });

  it.each([500, 502, 503])('maps %i', (status) => {
    expect(friendlyProviderError(withStatus(status), P)).toBe(
      t('errors.providerDown', { provider: P }),
    );
  });

  it('maps a fetch TypeError without a status', () => {
    expect(friendlyProviderError(new TypeError('Failed to fetch'), P)).toBe(
      t('errors.unreachable', { provider: P }),
    );
  });

  it("maps Safari's TypeError 'Load failed' without a status", () => {
    expect(friendlyProviderError(new TypeError('Load failed'), P)).toBe(
      t('errors.unreachable', { provider: P }),
    );
  });

  it("keeps a non-TypeError 'Load failed' unchanged", () => {
    expect(friendlyProviderError(new Error('Load failed'), P)).toBe('Load failed');
  });

  it('keeps the original message otherwise', () => {
    expect(friendlyProviderError(withStatus(400), P)).toBe('raw');
    expect(friendlyProviderError(new Error('boom'), P)).toBe('boom');
    expect(friendlyProviderError(new TypeError('bad thing'), P)).toBe('bad thing');
    expect(friendlyProviderError('plain', P)).toBe('plain');
  });
});
