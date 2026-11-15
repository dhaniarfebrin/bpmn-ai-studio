import { useId } from 'react';
import type { ReactNode } from 'react';
import {
  ChevronDown,
  EyeOff,
  Info,
  Link2,
  Mail,
  Paperclip,
  Phone,
  Search,
  TriangleAlert,
} from 'lucide-react';
import type { Cond, Field } from '@/lib/forms/formSpec';
import { isFilled, type FormValue } from '@/lib/forms/formConditions';
import { t, useT } from '@/i18n';
import type { MessageKey } from '@/i18n';
import { resolveDateBound, type FieldError } from '@/lib/forms/fieldRules';
import { errorText, type ReviewMark } from './formHelpers';

/** `card`: a still picture of the field (overview, review, ghost). `live`: a field the viewer can fill. */
export type FieldMode = 'card' | 'live';
export interface FieldViewProps {
  field: Field;
  mode: FieldMode;
  value?: FormValue;
  onChange?: (value: FormValue) => void;
  onBlur?: () => void;
  error?: FieldError | null;
  /** The small variable key beside the label (overview). */
  showKey?: boolean;
  /** Label of the field a `showIf` reads, and the earlier task a `display` field comes from. */
  conditionLabel?: (cond: Cond) => string;
  /** The label of an option a `showIf` compares with, instead of its value. */
  conditionValue?: (cond: Cond, value: string | number) => string;
  sourceName?: string;
  mark?: ReviewMark;
}

const MARK_LABEL: Record<ReviewMark, MessageKey> = {
  new: 'forms.chip.new',
  changed: 'forms.chip.changed',
  yours: 'forms.chip.yours',
  removed: 'forms.chip.removed',
};

/** The `Rp` the viewer expects for rupiah, the ISO code for anything else. */
const currencySign = (code: string | undefined): string => (code === 'IDR' ? 'Rp' : (code ?? ''));

/** A value read from an earlier task, as the display field shows it. */
function displayText(value: FormValue): string {
  if (typeof value === 'boolean') return t(value ? 'forms.control.yes' : 'forms.control.no');
  return Array.isArray(value) ? value.join(', ') : String(value);
}

function describeCond(
  cond: Cond,
  labelOf: (cond: Cond) => string,
  valueOf: (cond: Cond, value: string | number) => string = (_cond, value) => String(value)
): string {
  const op = t(`forms.cond.${cond.op}` as MessageKey);
  const raw = cond.value;
  const value = Array.isArray(raw)
    ? raw.map((v) => valueOf(cond, v)).join(', ')
    : raw === true
      ? t('forms.control.yes')
      : raw === false
        ? t('forms.control.no')
        : raw === undefined
          ? ''
          : valueOf(cond, raw);
  return value === ''
    ? t('forms.cond.shownIfNoValue', { field: labelOf(cond), op })
    : t('forms.cond.shownIf', { field: labelOf(cond), op, value: String(value) });
}

function ControlBox({
  children,
  error,
  id,
}: {
  children: ReactNode;
  error?: boolean;
  id?: string;
}) {
  return (
    <div className="ff-input" data-invalid={error ? 'true' : undefined} id={id}>
      {children}
    </div>
  );
}

function Control({
  field,
  mode,
  value,
  onChange,
  onBlur,
  error,
  labelId,
  describedBy,
}: FieldViewProps & { labelId: string; describedBy?: string }) {
  const live = mode === 'live';
  const disabled = !live;
  const invalid = !!error;
  const text = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  const common = {
    disabled,
    tabIndex: live ? undefined : -1,
    'aria-labelledby': labelId,
    'aria-describedby': describedBy,
    'aria-invalid': invalid || undefined,
    'aria-required': field.required || undefined,
    onBlur,
  } as const;
  const opts = field.options ?? [];

  switch (field.kind) {
    case 'text': {
      const Icon =
        field.format === 'email'
          ? Mail
          : field.format === 'phone'
            ? Phone
            : field.format === 'url'
              ? Link2
              : null;
      return (
        <ControlBox error={invalid}>
          {Icon && <Icon className="ff-icon" aria-hidden="true" />}
          {field.prefix && <span className="ff-addon">{field.prefix}</span>}
          <input
            {...common}
            type={field.format === 'email' ? 'email' : 'text'}
            inputMode={field.format === 'phone' ? 'tel' : undefined}
            placeholder={field.placeholder ?? ''}
            value={text}
            maxLength={field.rules?.maxLength ? field.rules.maxLength + 50 : undefined}
            onChange={(e) => onChange?.(e.target.value)}
          />
          {field.suffix && <span className="ff-addon">{field.suffix}</span>}
        </ControlBox>
      );
    }
    case 'textarea':
      return (
        <div className="ff-textarea-wrap">
          <textarea
            {...common}
            className="ff-textarea"
            rows={field.rows ?? 3}
            placeholder={field.placeholder ?? ''}
            value={text}
            onChange={(e) => onChange?.(e.target.value)}
          />
          {field.rules?.maxLength !== undefined && (
            <span className="ff-counter">
              {text.length}/{field.rules.maxLength}
            </span>
          )}
        </div>
      );
    case 'number':
    case 'currency': {
      const isCurrency = field.kind === 'currency';
      return (
        <ControlBox error={invalid}>
          {(isCurrency ? currencySign(field.currency) : field.prefix) && (
            <span className="ff-addon">
              {isCurrency ? currencySign(field.currency) : field.prefix}
            </span>
          )}
          <input
            {...common}
            type="number"
            className={isCurrency ? 'ff-num-right' : undefined}
            placeholder={field.placeholder ?? '0'}
            step={field.rules?.step ?? (isCurrency ? 1 : 'any')}
            min={field.rules?.min}
            max={field.rules?.max}
            value={text}
            onChange={(e) => onChange?.(e.target.value)}
          />
          {!isCurrency && field.suffix && <span className="ff-addon">{field.suffix}</span>}
        </ControlBox>
      );
    }
    case 'date':
      return (
        <ControlBox error={invalid}>
          <input
            {...common}
            type="date"
            min={field.rules?.dateMin ? resolveDateBound(field.rules.dateMin) : undefined}
            max={field.rules?.dateMax ? resolveDateBound(field.rules.dateMax) : undefined}
            value={text}
            onChange={(e) => onChange?.(e.target.value)}
          />
        </ControlBox>
      );
    case 'boolean': {
      const yes = value === true;
      const no = value === false;
      if (field.appearance === 'checkbox')
        return (
          <label className="ff-check">
            <input
              {...common}
              type="checkbox"
              checked={yes}
              onChange={(e) => onChange?.(e.target.checked)}
            />
            <span>{t('forms.control.yes')}</span>
          </label>
        );
      return (
        <div
          className="ff-yesno"
          role="group"
          aria-labelledby={labelId}
          aria-describedby={describedBy}
        >
          {[true, false].map((answer) => (
            <button
              key={String(answer)}
              type="button"
              disabled={disabled}
              tabIndex={live ? undefined : -1}
              aria-pressed={answer ? yes : no}
              onClick={() => onChange?.(answer)}
              onBlur={onBlur}
            >
              {answer ? t('forms.control.yes') : t('forms.control.no')}
            </button>
          ))}
        </div>
      );
    }
    case 'select':
      return (
        <ControlBox error={invalid}>
          <select {...common} value={text} onChange={(e) => onChange?.(e.target.value)}>
            <option value="">{field.placeholder || t('forms.control.choose')}</option>
            {opts.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          {field.searchable ? (
            <Search className="ff-icon" aria-hidden="true" />
          ) : (
            <ChevronDown className="ff-icon" aria-hidden="true" />
          )}
        </ControlBox>
      );
    case 'radio':
    case 'checklist': {
      const radio = field.kind === 'radio';
      const picked = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
      const shown = live ? opts : opts.slice(0, 4);
      return (
        <div
          className="ff-options"
          role={radio ? 'radiogroup' : 'group'}
          aria-labelledby={labelId}
          aria-describedby={describedBy}
        >
          {shown.map((o) => (
            <label key={o.value} className="ff-opt">
              <input
                type={radio ? 'radio' : 'checkbox'}
                disabled={disabled}
                tabIndex={live ? undefined : -1}
                checked={picked.includes(o.value)}
                onBlur={onBlur}
                onChange={(e) =>
                  radio
                    ? onChange?.(o.value)
                    : onChange?.(
                        e.target.checked
                          ? [...picked, o.value]
                          : picked.filter((p) => p !== o.value)
                      )
                }
              />
              <span>{o.label}</span>
            </label>
          ))}
          {shown.length < opts.length && (
            <span className="ff-more">
              {t('forms.control.more', { n: opts.length - shown.length })}
            </span>
          )}
        </div>
      );
    }
    case 'file': {
      const accept = (field.rules?.accept ?? [])
        .map((a) => (a.startsWith('.') ? a : t(`forms.control.accept.${a}` as MessageKey)))
        .join(', ');
      const bits = [
        accept ? t('forms.control.fileTypes', { types: accept }) : '',
        field.rules?.maxSizeMb ? t('forms.control.fileSize', { mb: field.rules.maxSizeMb }) : '',
        field.rules?.multiple ? t('forms.control.fileMultiple') : '',
      ].filter(Boolean);
      return (
        <div className="ff-drop" aria-labelledby={labelId}>
          <Paperclip className="ff-icon" aria-hidden="true" />
          <span>{t('forms.control.file')}</span>
          {bits.length > 0 && <span className="ff-drop-meta">{bits.join(' · ')}</span>}
        </div>
      );
    }
    default:
      return null;
  }
}

/** One field of a form: label row, control, help text and the error. Section, divider and info are not input cards. */
export function FieldView(props: FieldViewProps) {
  const { field, mode, value, error, showKey, conditionLabel, conditionValue, sourceName, mark } = props;
  useT();
  const uid = useId();
  const labelId = `${uid}-label`;
  const messageId = `${uid}-msg`;

  if (field.kind === 'divider') return <hr className="ff-divider" data-field-kind="divider" />;

  if (field.kind === 'section')
    return (
      <div className="ff-section" data-field-kind="section" data-review={mark}>
        <b>{field.label}</b>
        {field.help && <span className="fl-meta">{field.help}</span>}
        {mark === 'new' && <span className="fl-chip ok ff-mini">{t('forms.chip.new')}</span>}
      </div>
    );

  if (field.kind === 'info')
    return (
      <div
        className="ff-info"
        data-tone={field.tone ?? 'neutral'}
        data-field-kind="info"
        role="note"
      >
        {field.tone === 'warning' ? (
          <TriangleAlert className="ff-icon" aria-hidden="true" />
        ) : (
          <Info className="ff-icon" aria-hidden="true" />
        )}
        <span>{field.text}</span>
      </div>
    );

  const conditional = field.showIf && mode === 'card' && conditionLabel;
  const hasMessage = !!error || !!field.help;
  return (
    <div
      className="ff-card"
      data-field-kind={field.kind}
      data-field-key={field.key}
      data-conditional={conditional ? 'true' : undefined}
      data-review={mark}
    >
      <div className="ff-label-row">
        <span id={labelId} className="ff-label">
          {field.label}
          {field.required && (
            <span className="ff-req" aria-hidden="true">
              *
            </span>
          )}
          {field.required && <span className="sr-only"> ({t('forms.error.required')})</span>}
        </span>
        <span className="ff-label-side">
          {mark && (
            <span
              className={`fl-chip ${mark === 'new' ? 'ok' : mark === 'changed' ? 'warn' : 'muted'} ff-mini`}
            >
              {t(MARK_LABEL[mark])}
            </span>
          )}
          {showKey && <span className="ff-key">{field.key}</span>}
        </span>
      </div>
      {conditional && (
        <span className="fl-chip muted ff-cond">
          <EyeOff className="ff-icon-s" aria-hidden="true" />
          {describeCond(field.showIf!, conditionLabel!, conditionValue)}
        </span>
      )}
      {field.kind === 'display' ? (
        <div className="ff-display" aria-labelledby={labelId}>
          <span
            className="ff-display-value"
            data-filled={mode === 'live' && isFilled(value) ? '' : undefined}
          >
            {mode === 'live' && isFilled(value) ? displayText(value) : t('forms.control.sample')}
          </span>
          {sourceName && (
            <span className="fl-meta">{t('forms.control.from', { task: sourceName })}</span>
          )}
        </div>
      ) : (
        <Control {...props} labelId={labelId} describedBy={hasMessage ? messageId : undefined} />
      )}
      {hasMessage && (
        <p id={messageId} className="ff-help" data-error={error ? 'true' : undefined}>
          {error ? errorText(error) : field.help}
        </p>
      )}
    </div>
  );
}
