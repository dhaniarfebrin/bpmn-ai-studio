import { t } from '../../i18n';

/** `input`: the stored file is unusable. `invalid`: no usable reply. `apply`: the reply does not apply. `truncated`: the output limit. */
export type DmnChangeErrorCode = 'input' | 'invalid' | 'apply' | 'truncated';

export class DmnChangeError extends Error {
  code: DmnChangeErrorCode;
  constructor(code: DmnChangeErrorCode, message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'DmnChangeError';
    this.code = code;
  }
}

/**
 * The words the user reads for a failed decision change, by code. Kept apart from the transport so the chat
 * can map an error without loading dmn-moddle.
 */
export function dmnChangeMessage(error: DmnChangeError): string {
  switch (error.code) {
    case 'input':
      return t('dmn.chat.error.input');
    case 'apply':
      return t('dmn.chat.error.apply');
    case 'truncated':
      return t('errors.tooLarge');
    default:
      return t('dmn.chat.error.invalid');
  }
}
