import { EyeOff, X } from 'lucide-react';
import { useT } from '@/i18n';
import type { MessageKey } from '@/i18n';
import type { FieldPatch } from '@/lib/forms/formOps';
import type { Cond, Field, FormSpec } from '@/lib/forms/formSpec';
import { CommitInput } from './CommitInput';
import { Row, Section, Select, NumberInput } from './controls';
import { buildCond, condTypeOf, conditionSources, opsFor } from './conditions';

type Commit = (patch: FieldPatch, coalesce?: string) => string | null;

/** The Logic tab: "Show this field when [field] [is] [value]". One condition (all and any come later). */
export function ConditionEditor({
  field,
  form,
  commit,
}: {
  field: Field;
  form: FormSpec;
  commit: Commit;
}) {
  const t = useT();
  const sources = conditionSources(form.fields, field);
  const cond = field.showIf;
  const source = cond ? form.fields.find((f) => f.key === cond.field) : undefined;

  if (sources.length === 0 && !cond)
    return (
      <Section title={t('forms.logic.title')}>
        <p className="fe-empty-note">{t('forms.logic.noSources')}</p>
      </Section>
    );

  const set = (next: Cond) => commit({ showIf: next }, `showIf:${field.id}`);
  const ops = source ? opsFor(source) : [];
  const type = source ? condTypeOf(source) : 'text';

  const valueControl = () => {
    if (!cond || !source || cond.op === 'filled' || cond.op === 'empty') return null;
    const value = cond.value;
    if (type === 'boolean')
      return (
        <Select
          label={t('forms.logic.value')}
          value={value === false ? 'false' : 'true'}
          options={[
            { value: 'true', label: t('forms.control.yes') },
            { value: 'false', label: t('forms.control.no') },
          ]}
          onChange={(v) => set({ ...cond, value: v === 'true' })}
          testId="logic-value"
        />
      );
    if (type === 'choice' && cond.op === 'in') {
      const picked = Array.isArray(value) ? value : [];
      return (
        <div
          className="fe-checks"
          role="group"
          aria-label={t('forms.logic.value')}
          data-testid="logic-value"
        >
          {(source.options ?? []).map((o) => (
            <label key={o.value} className="fe-check">
              <input
                type="checkbox"
                checked={picked.includes(o.value)}
                onChange={(e) => {
                  const next = e.target.checked
                    ? [...picked, o.value]
                    : picked.filter((p) => p !== o.value);
                  set({ ...cond, value: next });
                }}
              />
              {o.label}
            </label>
          ))}
        </div>
      );
    }
    if (type === 'choice')
      return (
        <Select
          label={t('forms.logic.value')}
          value={typeof value === 'string' ? value : ''}
          options={(source.options ?? []).map((o) => ({ value: o.value, label: o.label }))}
          onChange={(v) => set({ ...cond, value: v })}
          testId="logic-value"
        />
      );
    if (type === 'number')
      return (
        <NumberInput
          label={t('forms.logic.value')}
          value={typeof value === 'number' ? value : undefined}
          nanText={t('forms.editor.err.number')}
          testId="logic-value"
          onCommit={(n) => (n === null ? t('forms.editor.err.number') : set({ ...cond, value: n }))}
        />
      );
    if (type === 'date')
      return (
        <input
          type="date"
          className="fe-input"
          aria-label={t('forms.logic.value')}
          data-testid="logic-value"
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => e.target.value && set({ ...cond, value: e.target.value })}
        />
      );
    return (
      <CommitInput
        className="fe-input"
        label={t('forms.logic.value')}
        testId="logic-value"
        value={typeof value === 'string' ? value : ''}
        onCommit={(v) => set({ ...cond, value: v })}
      />
    );
  };

  return (
    <Section title={t('forms.logic.title')} meta={t('forms.logic.meta')} testId="inspector-logic">
      <p className="fe-hint-text">{t('forms.logic.intro')}</p>
      <Row label={t('forms.logic.field')}>
        <Select
          label={t('forms.logic.field')}
          testId="logic-field"
          value={source?.key ?? ''}
          options={[
            ...(source ? [] : [{ value: '', label: t('forms.logic.pick') }]),
            ...sources.map((f) => ({ value: f.key, label: f.label || f.key })),
          ]}
          onChange={(key) => {
            const next = form.fields.find((f) => f.key === key);
            if (next) set(buildCond(next, opsFor(next)[0], cond));
          }}
        />
      </Row>
      {cond && source && (
        <>
          <Row label={t('forms.logic.op')}>
            <Select
              label={t('forms.logic.op')}
              testId="logic-op"
              value={cond.op}
              options={ops.map((op) => ({ value: op, label: t(`forms.cond.${op}` as MessageKey) }))}
              onChange={(op) => set(buildCond(source, op as Cond['op'], cond))}
            />
          </Row>
          {cond.op !== 'filled' && cond.op !== 'empty' && (
            <Row label={t('forms.logic.value')}>{valueControl()}</Row>
          )}
        </>
      )}
      {cond && !source && (
        <p className="fe-note" data-tone="warn">
          {t('forms.issue.condRefMissing', { field: field.label || field.key })}
        </p>
      )}
      {cond && (
        <button
          type="button"
          className="fl-btn fe-outline fe-remove-cond"
          data-testid="logic-remove"
          onClick={() => commit({ showIf: undefined }, `showIf:${field.id}`)}
        >
          <X size={14} strokeWidth={1.75} aria-hidden="true" />
          {t('forms.logic.remove')}
        </button>
      )}
      {!cond && (
        <p className="fe-empty-note">
          <EyeOff size={14} strokeWidth={1.75} aria-hidden="true" /> {t('forms.logic.always')}
        </p>
      )}
    </Section>
  );
}
