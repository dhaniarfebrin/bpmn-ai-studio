import type { Cond, Field, FormSpec } from '@/lib/forms/formSpec';
import type { FormValues } from '@/lib/forms/formConditions';
import type { FormIssue } from '@/lib/forms/formValidate';
import type { MergeResult } from '@/lib/forms/formMerge';
import { t } from '@/i18n';
import type { MessageKey } from '@/i18n';
import type { FieldError } from '@/lib/forms/fieldRules';

/** Review marks: where a field stands in an AI draft that waits for Apply. */
export type ReviewMark = 'new' | 'changed' | 'yours' | 'removed';

export function errorText(error: FieldError): string {
  return t(`forms.error.${error.code}` as MessageKey, error.params);
}

export const WIDTH_CLASS = { full: 'ff-w6', half: 'ff-w3', third: 'ff-w2' } as const;

/** Grid span of a field: its own width, else the form's default columns. Headings, dividers and notes take the whole row. */
export const fieldSpan = (field: Field, columns?: 1 | 2): string =>
  field.kind === 'section' || field.kind === 'divider' || field.kind === 'info'
    ? 'ff-w6'
    : WIDTH_CLASS[field.width ?? (columns === 2 ? 'half' : 'full')];

export function defaultValues(form: FormSpec): FormValues {
  const out: FormValues = {};
  for (const f of form.fields) if (f.defaultValue !== undefined) out[f.key] = f.defaultValue;
  return out;
}

/** Label of the field a condition reads, falling back to its key. */
export function conditionLabeler(form: FormSpec) {
  return (cond: Cond) => form.fields.find((f) => f.key === cond.field)?.label || cond.field;
}

/** Label of the option a condition compares with (its value when there is no such option). */
export function conditionValueLabeler(form: FormSpec) {
  return (cond: Cond, value: string | number) =>
    form.fields.find((f) => f.key === cond.field)?.options?.find((o) => o.value === value)?.label ??
    String(value);
}

export function fieldCountText(n: number): string {
  return n === 1 ? t('forms.fields.one') : t('forms.fields.other', { n });
}

export const issueText = (issue: FormIssue): string =>
  t(`forms.issue.${issue.code}` as MessageKey, { field: issue.fieldKey ?? '' });

/** Review marks by field id for a draft waiting for Apply. A field the user wrote or edited is `yours`. */
export function reviewMarks(spec: FormSpec, merge: MergeResult): Record<string, ReviewMark> {
  const marks: Record<string, ReviewMark> = {};
  const added = new Set(merge.addedIds);
  const updated = new Set(merge.updatedIds);
  for (const f of spec.fields) {
    if (added.has(f.id)) marks[f.id] = 'new';
    else if (updated.has(f.id)) marks[f.id] = 'changed';
    else if (f.origin === 'user' || f.edited) marks[f.id] = 'yours';
  }
  return marks;
}
