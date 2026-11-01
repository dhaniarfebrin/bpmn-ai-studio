import { useId } from 'react';
import type { ReactNode } from 'react';
import { CommitInput } from './CommitInput';

/** A labelled row of the inspector: label (with an optional hint on the right) over a control. */
export function Row({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: string;
  hint?: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="fe-row">
      <label className="fe-row-label" htmlFor={htmlFor}>
        {label}
        {hint && <span className="fl-meta">{hint}</span>}
      </label>
      {children}
    </div>
  );
}

/** A titled group of rows, as the mockup's Basics / Options / Behaviour. */
export function Section({
  title,
  meta,
  children,
  testId,
}: {
  title: string;
  meta?: string;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <section className="fe-acc" data-testid={testId}>
      <div className="fe-acc-head">
        {title}
        {meta && <span className="fl-meta">{meta}</span>}
      </div>
      <div className="fe-acc-body">{children}</div>
    </section>
  );
}

/** A switch with a line of explanation under its name. */
export function Toggle({
  label,
  hint,
  checked,
  mixed,
  onChange,
  testId,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  mixed?: boolean;
  onChange: (next: boolean) => void;
  testId?: string;
}) {
  const id = useId();
  return (
    <div className="fe-toggle">
      <div>
        <span id={id}>{label}</span>
        {hint && <small>{hint}</small>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={mixed ? 'mixed' : checked}
        aria-labelledby={id}
        className="fe-switch"
        data-testid={testId}
        data-on={checked || undefined}
        data-mixed={mixed || undefined}
        onClick={() => onChange(!checked)}
      >
        <i />
      </button>
    </div>
  );
}

/** A few exclusive choices as a segmented control. */
export function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
  testId,
}: {
  label: string;
  value: T | undefined;
  options: { value: T; label: ReactNode; title?: string }[];
  onChange: (next: T) => void;
  testId?: string;
}) {
  return (
    <div className="fl-seg fe-seg" role="group" aria-label={label} data-testid={testId}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          aria-pressed={value === o.value}
          title={o.title}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A number box. Empty clears the value; anything that is not a number is refused with `nanText`. */
export function NumberInput({
  label,
  value,
  onCommit,
  nanText,
  placeholder,
  testId,
}: {
  label: string;
  value: number | undefined;
  /** `null` clears. Returns why the number was refused, or null. */
  onCommit: (next: number | null) => string | null;
  nanText: string;
  placeholder?: string;
  testId?: string;
}) {
  return (
    <CommitInput
      className="fe-input"
      inputMode="decimal"
      label={label}
      testId={testId}
      placeholder={placeholder}
      value={value === undefined ? '' : String(value)}
      onCommit={(raw) => {
        const text = raw.trim();
        if (text === '') return onCommit(null);
        const n = Number(text.replace(',', '.'));
        return Number.isFinite(n) ? onCommit(n) : nanText;
      }}
    />
  );
}

/** A native select styled as an input. */
export function Select({
  label,
  value,
  options,
  onChange,
  testId,
  id,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (next: string) => void;
  testId?: string;
  id?: string;
}) {
  return (
    <select
      id={id}
      className="fe-input fe-select"
      aria-label={label}
      value={value}
      data-testid={testId}
      onChange={(e) => onChange(e.target.value)}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
