import { t } from '../../i18n';

/** `input`: the stored forms are unusable. `invalid`: no usable reply. `apply`: the reply does not apply. `truncated`: the output limit. */
export type FormChangeErrorCode = 'input' | 'invalid' | 'apply' | 'truncated';

export class FormChangeError extends Error {
  code: FormChangeErrorCode;
  constructor(code: FormChangeErrorCode, message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'FormChangeError';
    this.code = code;
  }
}

/** The words the user reads for a failed form change, by code. Internal text never reaches them. */
export function formChangeMessage(error: FormChangeError): string {
  switch (error.code) {
    case 'input':
      return t('forms.chat.error.input');
    case 'apply':
      return t('forms.chat.error.apply');
    case 'truncated':
      return t('errors.tooLarge');
    default:
      return t('forms.chat.error.invalid');
  }
}
