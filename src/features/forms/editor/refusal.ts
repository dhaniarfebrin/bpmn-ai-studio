import { t } from '@/i18n';
import type { OpResult } from '@/lib/forms/formOps';

/** Why an op was refused, in words, or null when it was taken. A null result means editing is locked right now. */
export function refusalText(result: OpResult | null): string | null {
  if (!result) return t('forms.editor.locked');
  if (result.ok) return null;
  if (result.detail === 'save') return t('forms.editor.saveFailed');
  switch (result.error) {
    case 'keyInvalid':
      return t('forms.editor.err.keyInvalid');
    case 'keyTaken':
      return t('forms.editor.err.keyTaken');
    case 'optionsRequired':
      return t('forms.editor.err.optionsRequired');
    case 'condSelf':
      return t('forms.editor.err.condSelf');
    case 'condRefMissing':
      return t('forms.editor.err.condRefMissing');
    case 'condCycle':
      return t('forms.editor.err.condCycle');
    case 'limit':
      return t('forms.editor.err.limit');
    case 'invalidField':
      if (/label/.test(result.detail ?? '')) return t('forms.editor.err.label');
      if (/option/.test(result.detail ?? '')) return t('forms.editor.err.options');
      return t('forms.editor.err.invalid');
    default:
      return t('forms.editor.err.invalid');
  }
}
