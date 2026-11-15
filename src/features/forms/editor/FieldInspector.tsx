import { useState } from 'react';
import { Copy, MoreHorizontal, Trash2 } from 'lucide-react';
import { useT } from '@/i18n';
import type { MessageKey } from '@/i18n';
import { changeKind, type FieldPatch } from '@/lib/forms/formOps';
import {
  FORM_LIMITS,
  PATTERN_PRESETS,
  allowedRules,
  isChoiceKind,
  isInputKind,
  isLayoutKind,
  uniqueKey,
  type Field,
  type FieldKind,
  type FormSpec,
  type RuleKey,
} from '@/lib/forms/formSpec';
import type { FormIssue, FormIssueCode } from '@/lib/forms/formValidate';
import { validateValue } from '@/lib/forms/fieldRules';
import { errorText } from '../formHelpers';
import { Popover } from '../Popover';
import { CommitInput } from './CommitInput';
import { ConditionEditor } from './ConditionEditor';
import { Row, Section, Segmented, Select, NumberInput, Toggle } from './controls';
import { nonEnglishWords, suggestKey } from './keySuggest';
import { OptionsEditor } from './OptionsEditor';
import { isAutoKey, itemOf } from './fieldMeta';
import { PALETTE_ITEMS, draftFor } from './palette';
import { refusalText } from './refusal';
import type { useEditorActions } from './useEditorActions';

type Actions = ReturnType<typeof useEditorActions>;
type Commit = (patch: FieldPatch, coalesce?: string) => string | null;
type Tab = 'field' | 'validation' | 'logic';

export interface UsedIn {
  /** Where the key is read: a field of this form, or a form of another task. */
  text: string;
  /** A form of another task reads it: renaming the key would break that link. */
  elsewhere?: boolean;
}
export interface SourceChoice {
  taskId: string;
  taskName: string;
  fields: Field[];
}

interface Props {
  field: Field;
  form: FormSpec;
  actions: Actions;
  issues: FormIssue[];
  usedIn: UsedIn[];
  sources: SourceChoice[];
}

/** Which tab an issue belongs to, for the dot on the tab. */
const ISSUE_TAB: Partial<Record<FormIssueCode, Tab>> = {
  keyInvalid: 'field',
  keyDuplicate: 'field',
  labelEmpty: 'field',
  optionsMissing: 'field',
  optionDuplicate: 'field',
  displayNoSource: 'field',
  defaultMismatch: 'field',
  rangeInvalid: 'validation',
  patternInvalid: 'validation',
  patternRisky: 'validation',
  dateRangeInvalid: 'validation',
  condSelf: 'logic',
  condRefMissing: 'logic',
  condCycle: 'logic',
  condValueUnknown: 'logic',
};

const CURRENCIES = ['IDR', 'USD', 'EUR', 'SGD', 'GBP', 'JPY', 'AUD'];
const LOCALES = ['id-ID', 'en-US', 'en-GB', 'de-DE', 'ja-JP'];
const ACCEPT_PRESETS = ['pdf', 'image', 'word', 'excel'] as const;
const CONVERTIBLE: FieldKind[] = [
  'text',
  'textarea',
  'number',
  'currency',
  'date',
  'boolean',
  'select',
  'radio',
  'checklist',
  'file',
];

/** `today`, `today+7`, `today-3` or a date: the mode the bound editor shows and its number. */
function parseBound(bound: string | undefined): {
  mode: 'none' | 'today' | 'relative' | 'fixed';
  days: number;
} {
  if (!bound) return { mode: 'none', days: 0 };
  if (bound === 'today') return { mode: 'today', days: 0 };
  const rel = /^today([+-]\d+)$/.exec(bound);
  if (rel) return { mode: 'relative', days: Number(rel[1]) };
  return { mode: 'fixed', days: 0 };
}
const boundText = (days: number): string =>
  days === 0 ? 'today' : days > 0 ? `today+${days}` : `today-${-days}`;

function BoundEditor({
  label,
  value,
  onChange,
  nan,
}: {
  label: string;
  value: string | undefined;
  onChange: (next: string | undefined) => string | null;
  nan: string;
}) {
  const t = useT();
  const { mode, days } = parseBound(value);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <Row label={label}>
      <div className="fe-bound">
        <Select
          label={label}
          value={mode}
          options={[
            { value: 'none', label: t('forms.val.bound.none') },
            { value: 'today', label: t('forms.val.bound.today') },
            { value: 'relative', label: t('forms.val.bound.relative') },
            { value: 'fixed', label: t('forms.val.bound.fixed') },
          ]}
          onChange={(m) =>
            onChange(
              m === 'none'
                ? undefined
                : m === 'today'
                  ? 'today'
                  : m === 'relative'
                    ? 'today+7'
                    : today
            )
          }
        />
        {mode === 'relative' && (
          <NumberInput
            label={t('forms.val.bound.days')}
            value={days}
            nanText={nan}
            placeholder="+7"
            onCommit={(n) => onChange(boundText(Math.trunc(n ?? 0)))}
          />
        )}
        {mode === 'fixed' && (
          <input
            type="date"
            className="fe-input"
            aria-label={label}
            value={value ?? ''}
            onChange={(e) => e.target.value && onChange(e.target.value)}
          />
        )}
      </div>
    </Row>
  );
}

function ValidationTab({ field, commit }: { field: Field; commit: Commit }) {
  const t = useT();
  const [sample, setSample] = useState('');
  const rules = field.rules ?? {};
  const allowed = allowedRules(field.kind);
  const has = (k: RuleKey) => allowed.includes(k);
  const set = (k: RuleKey, v: unknown) =>
    commit({ rules: { ...rules, [k]: v } }, `rule:${k}:${field.id}`);
  const nan = t('forms.editor.err.number');
  const num = (k: RuleKey, label: string, placeholder?: string) => (
    <Row label={label} key={k}>
      <NumberInput
        label={label}
        testId={`rule-${k}`}
        value={rules[k] as number | undefined}
        nanText={nan}
        placeholder={placeholder}
        onCommit={(n) => set(k, n ?? undefined)}
      />
    </Row>
  );

  if (allowed.length === 0)
    return (
      <Section title={t('forms.val.title')}>
        <p className="fe-empty-note">{t('forms.val.none')}</p>
      </Section>
    );

  const accept = rules.accept ?? [];
  const custom = accept.filter((a) => a.startsWith('.')).join(', ');
  const trySample = field.kind === 'text' && (rules.preset || rules.pattern || field.format);
  const sampleError = trySample && sample ? validateValue(field, sample) : null;

  return (
    <>
      {(has('minLength') || has('maxLength')) && (
        <Section title={t('forms.val.length')} testId="inspector-validation">
          <div className="fe-two">
            {num('minLength', t('forms.val.minLength'))}
            {num('maxLength', t('forms.val.maxLength'))}
          </div>
        </Section>
      )}
      {has('preset') && (
        <Section title={t('forms.val.format')}>
          <Row label={t('forms.val.preset')}>
            <Select
              label={t('forms.val.preset')}
              testId="rule-preset"
              value={rules.preset ?? ''}
              options={[
                { value: '', label: t('forms.val.preset.none') },
                ...PATTERN_PRESETS.map((p) => ({
                  value: p,
                  label: t(`forms.val.preset.${p}` as MessageKey),
                })),
              ]}
              onChange={(v) => void set('preset', v || undefined)}
            />
          </Row>
          {!rules.preset && (
            <>
              <Row label={t('forms.val.pattern')} hint={t('forms.val.pattern.hint')}>
                <CommitInput
                  className="fe-input"
                  mono
                  testId="rule-pattern"
                  label={t('forms.val.pattern')}
                  maxLength={FORM_LIMITS.pattern}
                  value={rules.pattern ?? ''}
                  onCommit={(v) => {
                    if (v !== '') {
                      try {
                        new RegExp(v);
                      } catch {
                        return t('forms.val.pattern.bad');
                      }
                    }
                    return set('pattern', v === '' ? undefined : v);
                  }}
                />
              </Row>
              {rules.pattern && (
                <Row label={t('forms.val.patternMessage')}>
                  <CommitInput
                    className="fe-input"
                    label={t('forms.val.patternMessage')}
                    maxLength={FORM_LIMITS.patternMessage}
                    value={rules.patternMessage ?? ''}
                    onCommit={(v) => set('patternMessage', v === '' ? undefined : v)}
                  />
                </Row>
              )}
            </>
          )}
          {trySample && (
            <Row label={t('forms.val.try')}>
              <input
                className="fe-input"
                aria-label={t('forms.val.try')}
                placeholder={t('forms.val.tryPh')}
                value={sample}
                onChange={(e) => setSample(e.target.value)}
              />
              {sample && (
                <p
                  className="fe-note"
                  data-tone={sampleError ? 'danger' : 'ok'}
                  data-testid="rule-try-result"
                >
                  {sampleError ? errorText(sampleError) : t('forms.val.tryOk')}
                </p>
              )}
            </Row>
          )}
        </Section>
      )}
      {(has('min') || has('max') || has('step') || has('decimals')) && (
        <Section title={t('forms.val.range')} testId="inspector-validation">
          <div className="fe-two">
            {has('min') && num('min', t('forms.val.min'))}
            {has('max') && num('max', t('forms.val.max'))}
          </div>
          <div className="fe-two">
            {has('step') && num('step', t('forms.val.step'))}
            {has('decimals') && num('decimals', t('forms.val.decimals'))}
          </div>
        </Section>
      )}
      {(has('dateMin') || has('dateMax') || has('disallowPast')) && (
        <Section title={t('forms.val.dates')} testId="inspector-validation">
          <BoundEditor
            label={t('forms.val.dateMin')}
            value={rules.dateMin}
            nan={nan}
            onChange={(v) => set('dateMin', v)}
          />
          <BoundEditor
            label={t('forms.val.dateMax')}
            value={rules.dateMax}
            nan={nan}
            onChange={(v) => set('dateMax', v)}
          />
          <Toggle
            label={t('forms.val.disallowPast')}
            hint={t('forms.val.disallowPast.hint')}
            checked={!!rules.disallowPast}
            onChange={(on) => void set('disallowPast', on || undefined)}
            testId="rule-disallowPast"
          />
        </Section>
      )}
      {(has('accept') || has('maxSizeMb') || has('multiple')) && (
        <Section title={t('forms.val.files')} testId="inspector-validation">
          <Row label={t('forms.val.accept')}>
            <div className="fe-chips" role="group" aria-label={t('forms.val.accept')}>
              {ACCEPT_PRESETS.map((a) => (
                <button
                  key={a}
                  type="button"
                  className="fl-chip muted fe-chip-btn"
                  aria-pressed={accept.includes(a)}
                  data-testid={`accept-${a}`}
                  onClick={() => {
                    const next = accept.includes(a)
                      ? accept.filter((x) => x !== a)
                      : [...accept, a];
                    set('accept', next.length ? next : undefined);
                  }}
                >
                  {t(`forms.control.accept.${a}` as MessageKey)}
                </button>
              ))}
            </div>
            <CommitInput
              className="fe-input"
              label={t('forms.val.acceptOther')}
              placeholder={t('forms.val.acceptOtherPh')}
              value={custom}
              onCommit={(v) => {
                const extra = v
                  .split(/[,\s]+/)
                  .filter(Boolean)
                  .map((x) => (x.startsWith('.') ? x : `.${x}`).toLowerCase());
                if (extra.some((x) => !/^\.[a-z0-9]{1,8}$/.test(x)))
                  return t('forms.val.acceptBad');
                const next = [...accept.filter((a) => !a.startsWith('.')), ...extra];
                return set('accept', next.length ? next : undefined);
              }}
            />
          </Row>
          <Row label={t('forms.val.maxSize')}>
            <NumberInput
              label={t('forms.val.maxSize')}
              value={rules.maxSizeMb}
              nanText={nan}
              testId="rule-maxSizeMb"
              onCommit={(n) => set('maxSizeMb', n ?? undefined)}
            />
          </Row>
          <Toggle
            label={t('forms.val.multiple')}
            checked={!!rules.multiple}
            onChange={(on) => void set('multiple', on || undefined)}
            testId="rule-multiple"
          />
        </Section>
      )}
    </>
  );
}

function DefaultControl({ field, commit }: { field: Field; commit: Commit }) {
  const t = useT();
  const d = field.defaultValue;
  const set = (v: Field['defaultValue']) => commit({ defaultValue: v }, `default:${field.id}`);
  switch (field.kind) {
    case 'text':
    case 'textarea':
      return (
        <CommitInput
          className="fe-input"
          label={t('forms.insp.default')}
          value={typeof d === 'string' ? d : ''}
          maxLength={FORM_LIMITS.defaultText}
          onCommit={(v) => set(v === '' ? undefined : v)}
        />
      );
    case 'number':
    case 'currency':
      return (
        <NumberInput
          label={t('forms.insp.default')}
          value={typeof d === 'number' ? d : undefined}
          nanText={t('forms.editor.err.number')}
          onCommit={(n) => set(n ?? undefined)}
        />
      );
    case 'date':
      return (
        <input
          type="date"
          className="fe-input"
          aria-label={t('forms.insp.default')}
          value={typeof d === 'string' ? d : ''}
          onChange={(e) => void set(e.target.value || undefined)}
        />
      );
    case 'boolean':
      return (
        <Segmented
          label={t('forms.insp.default')}
          value={d === true ? 'yes' : d === false ? 'no' : 'none'}
          options={[
            { value: 'none', label: t('forms.insp.default.none') },
            { value: 'yes', label: t('forms.control.yes') },
            { value: 'no', label: t('forms.control.no') },
          ]}
          onChange={(v) => void set(v === 'none' ? undefined : v === 'yes')}
        />
      );
    default:
      return null;
  }
}

function FieldTab({ field, form, actions, usedIn, sources, commit }: Props & { commit: Commit }) {
  const t = useT();
  const others = new Set(form.fields.filter((f) => f.id !== field.id).map((f) => f.key));
  // The key follows the label only on a field the user made and nothing outside this form reads. A copy of earlier
  // data keeps its source's key, and an AI field keeps the key the model chose: other forms and gateways know it.
  const auto =
    field.kind !== 'display' &&
    field.origin === 'user' &&
    !usedIn.some((u) => u.elsewhere) &&
    isAutoKey(field, others);
  const foreign = nonEnglishWords(field.key);
  const suggestion = uniqueKey(suggestKey(field.label, field.kind), others);
  const kind = field.kind;
  const input = isInputKind(kind);
  const layout = isLayoutKind(kind);
  const hasPlaceholder = ['text', 'textarea', 'number', 'currency', 'date', 'select'].includes(
    kind
  );
  const source = sources.find((s) => s.taskId === field.sourceTaskId);
  const hasDefault = ['text', 'textarea', 'number', 'currency', 'date', 'boolean'].includes(kind);

  const keyNote =
    foreign.length > 0 ? (
      <span data-testid="key-warning">
        {t('forms.insp.key.foreign', { words: foreign.join(', ') })}{' '}
        {suggestion !== field.key && (
          <button
            type="button"
            className="fe-link"
            onClick={() => void commit({ key: suggestion }, `key:${field.id}`)}
          >
            {t('forms.insp.key.use', { key: suggestion })}
          </button>
        )}
      </span>
    ) : auto ? (
      t('forms.insp.key.auto')
    ) : usedIn.length > 0 ? null : (
      t('forms.insp.key.hint')
    );

  return (
    <>
      <Section title={t('forms.insp.basics')} testId="inspector-basics">
        {kind === 'info' ? (
          <>
            <Row label={t('forms.insp.infoText')}>
              <CommitInput
                multiline
                rows={4}
                className="fe-input"
                testId="field-text"
                label={t('forms.insp.infoText')}
                maxLength={FORM_LIMITS.text}
                value={field.text ?? ''}
                onCommit={(v) => commit({ text: v }, `text:${field.id}`)}
              />
            </Row>
            <Row label={t('forms.insp.tone')}>
              <Segmented
                label={t('forms.insp.tone')}
                value={field.tone ?? 'neutral'}
                options={[
                  { value: 'neutral', label: t('forms.insp.tone.neutral') },
                  { value: 'info', label: t('forms.insp.tone.info') },
                  { value: 'warning', label: t('forms.insp.tone.warning') },
                ]}
                onChange={(v) => void commit({ tone: v === 'neutral' ? undefined : v })}
              />
            </Row>
          </>
        ) : kind === 'divider' ? (
          <p className="fe-empty-note">{t('forms.insp.dividerNote')}</p>
        ) : (
          <Row label={t('forms.insp.label')} htmlFor="insp-label">
            <CommitInput
              id="insp-label"
              className="fe-input"
              testId="field-label"
              label={t('forms.insp.label')}
              maxLength={FORM_LIMITS.label}
              value={field.label}
              onCommit={(label) => {
                const nextKey =
                  auto && !layout ? uniqueKey(suggestKey(label, kind), others) : field.key;
                return commit(
                  nextKey !== field.key ? { label, key: nextKey } : { label },
                  `label:${field.id}`
                );
              }}
            />
          </Row>
        )}
        {(input || kind === 'display' || kind === 'section') && (
          <Row label={t('forms.insp.help')} hint={t('forms.insp.optional')}>
            <CommitInput
              multiline
              rows={2}
              className="fe-input"
              testId="field-help"
              label={t('forms.insp.help')}
              maxLength={FORM_LIMITS.help}
              value={field.help ?? ''}
              onCommit={(v) => commit({ help: v === '' ? undefined : v }, `help:${field.id}`)}
            />
          </Row>
        )}
        {hasPlaceholder && (
          <Row label={t('forms.insp.placeholder')} hint={t('forms.insp.optional')}>
            <CommitInput
              className="fe-input"
              testId="field-placeholder"
              label={t('forms.insp.placeholder')}
              maxLength={FORM_LIMITS.placeholder}
              value={field.placeholder ?? ''}
              onCommit={(v) =>
                commit({ placeholder: v === '' ? undefined : v }, `placeholder:${field.id}`)
              }
            />
          </Row>
        )}
      </Section>

      {(input || kind === 'display') && (
        <Section
          title={t('forms.insp.variable')}
          meta={t('forms.insp.variable.meta')}
          testId="inspector-key"
        >
          {kind === 'display' && (
            <Row label={t('forms.insp.source')}>
              <Select
                label={t('forms.insp.source')}
                testId="field-source-task"
                value={field.sourceTaskId ?? ''}
                options={[
                  { value: '', label: t('forms.insp.source.pick') },
                  ...sources.map((s) => ({ value: s.taskId, label: s.taskName || s.taskId })),
                ]}
                onChange={(taskId) => {
                  const first = sources
                    .find((s) => s.taskId === taskId)
                    ?.fields.find((f) => !others.has(f.key));
                  void commit(
                    first
                      ? { sourceTaskId: taskId, key: first.key }
                      : { sourceTaskId: taskId || undefined }
                  );
                }}
              />
              {source && (
                <Select
                  label={t('forms.insp.source.field')}
                  testId="field-source-key"
                  value={source.fields.some((f) => f.key === field.key) ? field.key : ''}
                  options={[
                    { value: '', label: t('forms.insp.source.pickField') },
                    ...source.fields.map((f) => ({
                      value: f.key,
                      label: `${f.label || f.key} · ${f.key}`,
                    })),
                  ]}
                  onChange={(key) => key && void commit({ key })}
                />
              )}
            </Row>
          )}
          <Row label={t('forms.insp.key')} htmlFor="insp-key">
            <CommitInput
              id="insp-key"
              className="fe-input"
              mono
              testId="field-key"
              label={t('forms.insp.key')}
              maxLength={FORM_LIMITS.key}
              value={field.key}
              note={keyNote}
              onCommit={(key) => commit({ key }, `key:${field.id}`)}
            />
            {usedIn.length > 0 && (
              <p className="fe-note" data-testid="key-used-in">
                {t('forms.insp.key.usedIn', { list: usedIn.map((u) => u.text).join(', ') })}
              </p>
            )}
          </Row>
        </Section>
      )}

      {isChoiceKind(kind) && <OptionsEditor field={field} commit={commit} />}

      {(kind === 'text' ||
        kind === 'number' ||
        kind === 'currency' ||
        kind === 'textarea' ||
        kind === 'boolean' ||
        kind === 'select' ||
        hasDefault) && (
        <Section title={t('forms.insp.appearance')} testId="inspector-appearance">
          {kind === 'text' && (
            <>
              <Row label={t('forms.insp.format')}>
                <Segmented
                  label={t('forms.insp.format')}
                  testId="field-format"
                  value={field.format ?? 'none'}
                  options={[
                    { value: 'none', label: t('forms.insp.format.none') },
                    { value: 'email', label: t('forms.pal.email') },
                    { value: 'phone', label: t('forms.pal.phone') },
                    { value: 'url', label: t('forms.insp.format.url') },
                  ]}
                  onChange={(v) => void commit({ format: v === 'none' ? undefined : v })}
                />
              </Row>
            </>
          )}
          {(kind === 'text' || kind === 'number') && (
            <div className="fe-two">
              <Row label={t('forms.insp.prefix')}>
                <CommitInput
                  className="fe-input"
                  label={t('forms.insp.prefix')}
                  maxLength={FORM_LIMITS.affix}
                  value={field.prefix ?? ''}
                  onCommit={(v) =>
                    commit({ prefix: v === '' ? undefined : v }, `prefix:${field.id}`)
                  }
                />
              </Row>
              <Row label={t('forms.insp.suffix')}>
                <CommitInput
                  className="fe-input"
                  label={t('forms.insp.suffix')}
                  maxLength={FORM_LIMITS.affix}
                  value={field.suffix ?? ''}
                  onCommit={(v) =>
                    commit({ suffix: v === '' ? undefined : v }, `suffix:${field.id}`)
                  }
                />
              </Row>
            </div>
          )}
          {kind === 'currency' && (
            <div className="fe-two">
              <Row label={t('forms.insp.currency')}>
                <Select
                  label={t('forms.insp.currency')}
                  testId="field-currency"
                  value={field.currency ?? 'IDR'}
                  options={CURRENCIES.map((c) => ({ value: c, label: c }))}
                  onChange={(c) => void commit({ currency: c })}
                />
              </Row>
              <Row label={t('forms.insp.locale')}>
                <Select
                  label={t('forms.insp.locale')}
                  value={field.locale ?? 'id-ID'}
                  options={LOCALES.map((l) => ({ value: l, label: l }))}
                  onChange={(l) => void commit({ locale: l })}
                />
              </Row>
            </div>
          )}
          {kind === 'textarea' && (
            <Row label={t('forms.insp.rows')}>
              <Segmented
                label={t('forms.insp.rows')}
                value={field.rows ?? 3}
                options={[3, 5, 8].map((n) => ({ value: n as 3 | 5 | 8, label: String(n) }))}
                onChange={(n) => void commit({ rows: n })}
              />
            </Row>
          )}
          {kind === 'boolean' && (
            <Row label={t('forms.insp.appearance.boolean')}>
              <Segmented
                label={t('forms.insp.appearance.boolean')}
                value={field.appearance ?? 'buttons'}
                options={[
                  { value: 'buttons', label: t('forms.insp.appearance.buttons') },
                  { value: 'checkbox', label: t('forms.insp.appearance.checkbox') },
                ]}
                onChange={(v) => void commit({ appearance: v === 'buttons' ? undefined : v })}
              />
            </Row>
          )}
          {hasDefault && (
            <Row label={t('forms.insp.default')} hint={t('forms.insp.optional')}>
              <DefaultControl field={field} commit={commit} />
            </Row>
          )}
          {kind === 'select' && (
            <Toggle
              label={t('forms.insp.searchable')}
              hint={t('forms.insp.searchable.hint')}
              checked={!!field.searchable}
              onChange={(on) => void commit({ searchable: on || undefined })}
            />
          )}
        </Section>
      )}

      {(input || !layout) && (
        <Section title={t('forms.insp.behaviour')} testId="inspector-behaviour">
          {input && (
            <>
              <Toggle
                label={t('forms.insp.required')}
                hint={t('forms.insp.required.hint')}
                checked={!!field.required}
                onChange={(on) => void commit({ required: on || undefined })}
                testId="field-required"
              />
              <Toggle
                label={t('forms.insp.readOnly')}
                hint={t('forms.insp.readOnly.hint')}
                checked={!!field.readOnly}
                onChange={(on) => void commit({ readOnly: on || undefined })}
              />
            </>
          )}
          {!layout && (
            <Row label={t('forms.insp.width')}>
              <Segmented
                label={t('forms.insp.width')}
                testId="field-width"
                value={field.width ?? 'full'}
                options={[
                  { value: 'full', label: t('forms.insp.width.full') },
                  { value: 'half', label: '½', title: t('forms.insp.width.half') },
                  { value: 'third', label: '⅓', title: t('forms.insp.width.third') },
                ]}
                onChange={(w) => actions.setWidth([field.id], w)}
              />
            </Row>
          )}
        </Section>
      )}
    </>
  );
}

/** The right card for one field: what it is, then Field, Validation and Logic. */
export function FieldInspector(props: Props) {
  const { field, form, actions, issues } = props;
  const t = useT();
  const [tab, setTab] = useState<Tab>('field');
  const item = itemOf(field);
  const Icon = item?.icon;
  const commit: Commit = (patch, coalesce) => refusalText(actions.patch(field.id, patch, coalesce));
  const dots = new Set(issues.filter((i) => i.fieldId === field.id).map((i) => ISSUE_TAB[i.code]));
  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'field', label: t('forms.insp.tab.field') },
    { id: 'validation', label: t('forms.insp.tab.validation') },
    { id: 'logic', label: t('forms.insp.tab.logic'), count: field.showIf ? 1 : 0 },
  ];
  const convert = (kind: FieldKind) => {
    const spec = form;
    const options =
      isChoiceKind(kind) && !field.options?.length
        ? draftFor(
            PALETTE_ITEMS.find((i) => i.kind === kind)!,
            spec,
            { label: (k) => t(k) }
          ).options
        : undefined;
    actions.run((s) => changeKind(s, field.id, kind, options ? { options } : undefined));
  };

  return (
    <>
      <div className="fe-insp-head">
        <span className="fe-insp-tile">
          {Icon && <Icon size={18} strokeWidth={1.75} aria-hidden="true" />}
        </span>
        <div className="fe-insp-title">
          <span className="fl-meta">{item ? t(item.label) : field.kind}</span>
          <span className="fl-title" data-testid="inspector-title">
            {field.label || field.key}
          </span>
        </div>
        <Popover
          trigger={({ open, toggle }) => (
            <button
              type="button"
              className="fl-btn icon"
              aria-haspopup="menu"
              aria-expanded={open}
              aria-label={t('forms.editor.more')}
              data-testid="inspector-menu"
              onClick={toggle}
            >
              <MoreHorizontal size={16} strokeWidth={1.75} />
            </button>
          )}
        >
          {(close) => (
            <div className="fw-menu fw-menu-right fe-more" role="menu">
              {CONVERTIBLE.includes(field.kind) && (
                <>
                  <div className="fe-menu-title">{t('forms.insp.changeType')}</div>
                  {CONVERTIBLE.map((kind) => {
                    const it = PALETTE_ITEMS.find((i) => i.kind === kind && !i.props?.format)!;
                    return (
                      <button
                        key={kind}
                        type="button"
                        role="menuitemradio"
                        aria-checked={kind === field.kind}
                        data-testid={`change-type-${kind}`}
                        onClick={() => {
                          convert(kind);
                          close();
                        }}
                      >
                        <it.icon size={14} strokeWidth={1.75} aria-hidden="true" />
                        {t(it.label)}
                      </button>
                    );
                  })}
                  <div className="fe-menu-sep" />
                </>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  actions.duplicate([field.id]);
                  close();
                }}
              >
                <Copy size={14} strokeWidth={1.75} aria-hidden="true" />
                {t('forms.editor.duplicate')}
              </button>
              <button
                type="button"
                role="menuitem"
                className="fe-danger"
                onClick={() => {
                  actions.remove([field.id]);
                  close();
                }}
              >
                <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
                {t('forms.editor.delete')}
              </button>
            </div>
          )}
        </Popover>
      </div>
      <div className="fe-insp-tabs">
        <div className="fl-seg" role="tablist" aria-label={t('forms.insp.tabs')}>
          {tabs.map(({ id, label, count }) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`insp-tab-${id}`}
              aria-selected={tab === id}
              aria-controls="insp-panel"
              data-testid={`insp-tab-${id}`}
              onClick={() => setTab(id)}
            >
              {label}
              {count ? <span className="fl-chip muted ff-mini fe-count">{count}</span> : null}
              {dots.has(id) && <span className="fe-dot" aria-hidden="true" />}
            </button>
          ))}
        </div>
      </div>
      <div
        className="fe-insp-body"
        role="tabpanel"
        id="insp-panel"
        aria-labelledby={`insp-tab-${tab}`}
      >
        {tab === 'field' && <FieldTab {...props} commit={commit} />}
        {tab === 'validation' && <ValidationTab field={field} commit={commit} />}
        {tab === 'logic' && <ConditionEditor field={field} form={form} commit={commit} />}
      </div>
    </>
  );
}
