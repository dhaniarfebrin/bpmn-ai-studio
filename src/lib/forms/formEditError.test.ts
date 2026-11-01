import { describe, expect, it } from 'vitest';
import { t, withLocale } from '../../i18n';
import { FormChangeError, formChangeMessage, type FormChangeErrorCode } from './formEditError';

describe('formChangeMessage', () => {
  const codes: FormChangeErrorCode[] = ['input', 'invalid', 'apply', 'truncated'];

  it.each(codes)('maps %s to a message of its own, in English and in Indonesian', (code) => {
    const error = new FormChangeError(code, 'internal text that must not reach the user');
    const en = withLocale('en', () => formChangeMessage(error));
    const id = withLocale('id', () => formChangeMessage(error));
    expect(en).not.toContain('internal text');
    expect(id).not.toContain('internal text');
    expect(en).not.toBe(id);
  });

  it('uses the shared "too large" text for the output limit', () => {
    expect(formChangeMessage(new FormChangeError('truncated', 'x'))).toBe(t('errors.tooLarge'));
  });

  it('gives each of the other codes a different message', () => {
    const messages = new Set(
      codes.map((code) => formChangeMessage(new FormChangeError(code, 'x')))
    );
    expect(messages.size).toBe(codes.length);
  });
});
