import { describe, expect, it } from 'vitest';
import { t } from '@/i18n';
import { errorStatus, friendlyProviderError, isQuotaExhausted, isStudioLimit, studioLimitCode } from './providerErrors';
import { ModelFormatError } from './richGraphParse';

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

  it('maps a 429 with insufficient_quota to the balance message', () => {
    const error = Object.assign(new Error('Too Many Requests'), {
      statusCode: 429,
      responseBody: '{"error":{"code":"insufficient_quota","message":"You exceeded your current quota"}}',
    });
    expect(isQuotaExhausted(error)).toBe(true);
    expect(friendlyProviderError(error, P)).toBe(t('errors.insufficientBalance', { provider: P }));
  });

  it('maps a daily-quota 429 to the balance message but a per-minute one to rate limit', () => {
    const body = (quotaId: string) =>
      `{"error":{"status":"RESOURCE_EXHAUSTED","details":[{"violations":[{"quotaId":"${quotaId}"}]}]}}`;
    const daily = Object.assign(new Error('quota'), {
      statusCode: 429,
      responseBody: body('GenerateRequestsPerDayPerProjectPerModel-FreeTier'),
    });
    const perMinute = Object.assign(new Error('quota'), {
      statusCode: 429,
      responseBody: body('GenerateRequestsPerMinutePerProjectPerModel-FreeTier'),
    });
    expect(friendlyProviderError(daily, P)).toBe(t('errors.insufficientBalance', { provider: P }));
    expect(isQuotaExhausted(perMinute)).toBe(false);
    expect(friendlyProviderError(perMinute, P)).toBe(t('errors.rateLimited', { provider: P }));
  });

  it('maps a 400 for an invalid key to the key message', () => {
    const error = Object.assign(new Error('Bad Request'), {
      statusCode: 400,
      responseBody: '{"error":{"message":"API key not valid. Please pass a valid API key.","status":"INVALID_ARGUMENT"}}',
    });
    expect(friendlyProviderError(error, P)).toBe(t('errors.keyRejected', { provider: P }));
  });

  it('maps a 400 for a low credit balance to the balance message', () => {
    const error = Object.assign(new Error('Your credit balance is too low to access the API.'), {
      statusCode: 400,
    });
    expect(friendlyProviderError(error, P)).toBe(t('errors.insufficientBalance', { provider: P }));
  });

  it.each([400, 422])('maps a %i that names the image to a clear message', (status) => {
    const error = Object.assign(new Error('Invalid request: image input is not supported by this model'), {
      statusCode: status,
    });
    expect(friendlyProviderError(error, P)).toBe(t('errors.imageRejected', { provider: P }));
    const viaBody = Object.assign(new Error('Bad Request'), {
      statusCode: status,
      responseBody: '{"error":{"message":"unknown variant `image_url`, expected `text`"}}',
    });
    expect(friendlyProviderError(viaBody, P)).toBe(t('errors.imageRejected', { provider: P }));
  });

  it('keeps the raw message for a 400 that does not mention images', () => {
    const error = Object.assign(new Error('max_tokens is too large'), { statusCode: 400 });
    expect(friendlyProviderError(error, P)).toBe('max_tokens is too large');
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

  it('maps a model format failure to a plain message without the raw details', () => {
    const raw = '[{"code":"invalid_type","path":["elements",8,"timer"]}]';
    const text = friendlyProviderError(new ModelFormatError(raw), P);
    expect(text).toBe(t('errors.badFormat'));
    expect(text).toBe(
      "The AI's answer did not fit the diagram format. Try asking for one change at a time.",
    );
    expect(text).not.toContain('invalid_type');
  });

  it('does not tell the user to ask for one change at a time when the AI answered with no diagram', () => {
    const text = friendlyProviderError(new ModelFormatError('Model returned no JSON.', { noJson: true }), P);
    expect(text).toBe(t('errors.noDiagram'));
    expect(text).toBe("The AI did not answer with a diagram. Try again, rephrase the request, or pick another model.");
    expect(text).not.toContain('one change at a time');
  });

  it('keeps an unknown error message but not the internal terms in it', () => {
    expect(friendlyProviderError(new Error('stripForEdit: invalid field laneId'), P)).toBe('the app: invalid field lane');
    expect(friendlyProviderError(new Error('Something odd'), P)).toBe('Something odd');
  });
});

describe('Studio limit codes', () => {
  const studioError = (statusCode: number, code: string) =>
    Object.assign(new Error('raw'), { statusCode, responseBody: JSON.stringify({ error: code }) });

  it.each([
    [429, 'quota_exceeded'],
    [429, 'message_call_cap'],
    [503, 'budget_exhausted'],
  ] as const)('reads %i %s from the response body and gives it a friendly text', (status, code) => {
    const error = studioError(status, code);
    expect(studioLimitCode(error)).toBe(code);
    expect(isStudioLimit(error)).toBe(true);
    expect(friendlyProviderError(error, 'Studio')).toBe(t(`errors.studio.${code}`));
  });

  it('reads the code from a nested cause message too', () => {
    const error = new Error('wrapped', { cause: Object.assign(new Error('quota_exceeded'), { statusCode: 429 }) });
    expect(errorStatus(error)).toBe(429);
    expect(studioLimitCode(error)).toBe('quota_exceeded');
  });

  it('reads the code through the SDK retry wrapper (lastError)', () => {
    const error = Object.assign(new Error('Failed after 3 attempts'), { lastError: studioError(429, 'quota_exceeded') });
    expect(errorStatus(error)).toBe(429);
    expect(studioLimitCode(error)).toBe('quota_exceeded');
  });

  it('ignores other 429 and 503 errors and other statuses', () => {
    expect(isStudioLimit(withStatus(429))).toBe(false);
    expect(isStudioLimit(withStatus(503))).toBe(false);
    expect(isStudioLimit(studioError(500, 'quota_exceeded'))).toBe(false);
    expect(friendlyProviderError(withStatus(429), P)).toBe(t('errors.rateLimited', { provider: P }));
  });
});
