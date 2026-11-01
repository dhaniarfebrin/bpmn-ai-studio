import type { FormValue } from '@/lib/forms/formConditions';
import type { Field } from '@/lib/forms/formSpec';
import { t } from '@/i18n';

/** A value as a person reads it: a yes or no, the label of a choice, a list. */
export function formatValue(field: Field | undefined, value: FormValue): string {
  if (typeof value === 'boolean') return t(value ? 'forms.control.yes' : 'forms.control.no');
  const label = (v: string) => field?.options?.find((o) => o.value === v)?.label ?? v;
  if (Array.isArray(value)) return value.map(label).join(', ');
  return typeof value === 'string' ? label(value) : String(value ?? '');
}
