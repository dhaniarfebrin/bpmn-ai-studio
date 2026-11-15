import { useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { hiddenFieldIds, type FormValue, type FormValues } from '@/lib/forms/formConditions';
import type { Field, FormSpec } from '@/lib/forms/formSpec';
import { countFields } from '@/lib/forms/formChatContext';
import { t, useT } from '@/i18n';
import { FieldView } from './FormFields';
import {
  conditionLabeler,
  defaultValues,
  fieldCountText,
  fieldSpan,
  type ReviewMark,
} from './formHelpers';
import { validateValue, type FieldError } from '@/lib/forms/fieldRules';

const isInput = (f: Field) =>
  f.kind !== 'section' && f.kind !== 'divider' && f.kind !== 'info' && f.kind !== 'display';

interface FormPreviewProps {
  form: FormSpec;
  /** One column, full-width fields: the Properties card. */
  compact?: boolean;
  /** Title and description above the fields (the workspace paper has its own). */
  head?: boolean;
  /** Names of the earlier tasks a `display` field reads from. */
  taskName?: (taskId: string) => string | undefined;
  /** Review marks by field id, for a draft waiting for Apply. */
  marks?: Readonly<Record<string, ReviewMark>>;
  /** Controlled values (the walkthrough owns them); without it the preview keeps its own. */
  values?: FormValues;
  onValuesChange?: (values: FormValues) => void;
  /** The Submit and Reset buttons. Default true. */
  footer?: boolean;
}

/**
 * The form as the person filling it sees it: the same field views as the overview, but live. Fields hidden by
 * `showIf` disappear, errors show on blur or on submit, and nothing is ever sent.
 */
export function FormPreview({
  form,
  compact = false,
  head = false,
  taskName,
  marks,
  values: controlled,
  onValuesChange,
  footer = true,
}: FormPreviewProps) {
  useT();
  const [own, setValues] = useState<FormValues>(() => defaultValues(form));
  const values = controlled ?? own;
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [attempted, setAttempted] = useState(false);
  const [sent, setSent] = useState(false);
  const rootRef = useRef<HTMLFormElement>(null);
  const labelOf = useMemo(() => conditionLabeler(form), [form]);

  const hidden = useMemo(() => hiddenFieldIds(form.fields, values), [form.fields, values]);
  const visible = useMemo(
    () => form.fields.filter((f) => !hidden.has(f.id)),
    [form.fields, hidden]
  );
  const errors = useMemo(() => {
    const out = new Map<string, FieldError>();
    for (const f of visible) {
      if (!isInput(f)) continue;
      const error = validateValue(f, values[f.key]);
      if (error) out.set(f.id, error);
    }
    return out;
  }, [visible, values]);

  const set = (key: string, value: FormValue) => {
    setSent(false);
    const next = { ...values, [key]: value };
    setValues(next);
    onValuesChange?.(next);
  };
  const touch = (id: string) => setTouched((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setAttempted(true);
    if (errors.size > 0) {
      setSent(false);
      // The first wrong field gets the focus, after the errors have rendered.
      requestAnimationFrame(() =>
        rootRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
      );
      return;
    }
    setSent(true);
  };
  const reset = () => {
    setValues(defaultValues(form));
    setTouched(new Set());
    setAttempted(false);
    setSent(false);
  };

  const count = countFields(form);
  return (
    <form
      ref={rootRef}
      className="ff-live"
      data-compact={compact || undefined}
      data-testid="form-preview"
      noValidate
      onSubmit={submit}
    >
      {head && (
        <header className="ff-head">
          {form.title && <h3>{form.title}</h3>}
          {form.description && <p>{form.description}</p>}
        </header>
      )}
      {attempted && errors.size > 0 && (
        <p className="ff-summary" role="alert">
          {t('forms.preview.summary', { n: errors.size })}
        </p>
      )}
      <div className="ff-grid" data-compact={compact || undefined}>
        {visible.map((f) => (
          <div key={f.id} className={fieldSpan(f, form.columns)}>
            <FieldView
              field={f}
              mode="live"
              value={values[f.key]}
              onChange={(v) => set(f.key, v)}
              onBlur={() => touch(f.id)}
              error={touched.has(f.id) || attempted ? (errors.get(f.id) ?? null) : null}
              conditionLabel={labelOf}
              sourceName={f.sourceTaskId ? taskName?.(f.sourceTaskId) : undefined}
              mark={marks?.[f.id]}
            />
          </div>
        ))}
      </div>
      {footer && (
        <footer className="ff-foot">
          <button type="submit" className="fl-btn primary ff-submit">
            {form.submitLabel || t('forms.preview.submit')}
          </button>
          <button type="button" className="fl-btn" onClick={reset}>
            {t('forms.preview.reset')}
          </button>
          <span className="fl-meta ff-foot-meta">{fieldCountText(count)}</span>
        </footer>
      )}
      {sent && (
        <p className="ff-sent" role="status">
          {t('forms.preview.sent')}
        </p>
      )}
    </form>
  );
}
