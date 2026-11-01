import { describe, expect, it } from 'vitest';
import { t, withLocale } from '../../i18n';
import { DmnChangeError, dmnChangeMessage, type DmnChangeErrorCode } from './dmnChangeError';

describe('dmnChangeMessage', () => {
  const codes: DmnChangeErrorCode[] = ['input', 'invalid', 'apply', 'truncated'];

  it.each(codes)('maps %s to a message of its own, in English and in Indonesian', (code) => {
    const error = new DmnChangeError(code, 'internal text that must not reach the user');
    const en = withLocale('en', () => dmnChangeMessage(error));
    const id = withLocale('id', () => dmnChangeMessage(error));
    expect(en).not.toContain('internal text');
    expect(id).not.toContain('internal text');
    expect(en).not.toBe(id);
  });

  it('uses the shared "too large" text for the output limit', () => {
    expect(dmnChangeMessage(new DmnChangeError('truncated', 'x'))).toBe(t('errors.tooLarge'));
  });

  it('gives each of the other codes a different message', () => {
    const messages = new Set(codes.map((code) => dmnChangeMessage(new DmnChangeError(code, 'x'))));
    expect(messages.size).toBe(codes.length);
  });
});
