import { useId, useState } from 'react';
import type { ReactNode } from 'react';

interface Props {
  value: string;
  /** Called on every change. Returns why the change was refused, or null when it was taken. */
  onCommit: (value: string) => string | null;
  multiline?: boolean;
  rows?: number;
  className?: string;
  placeholder?: string;
  label?: string;
  mono?: boolean;
  maxLength?: number;
  testId?: string;
  disabled?: boolean;
  /** Extra text under the control (a hint or a warning). */
  note?: ReactNode;
  inputMode?: 'text' | 'numeric' | 'decimal';
  id?: string;
}

/**
 * A text control that keeps what is being typed while the stored value is not able to hold it yet (an empty label, a
 * key that is already taken). A refusal shows under the control; leaving the control puts the stored value back.
 */
export function CommitInput({
  value,
  onCommit,
  multiline,
  rows = 2,
  className,
  placeholder,
  label,
  mono,
  maxLength,
  testId,
  disabled,
  note,
  inputMode,
  id,
}: Props) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const uid = useId();
  const noteId = `${uid}-note`;

  // Undo, redo or another selection changes the stored value under the control.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(value);
    setError(null);
  }

  const change = (next: string) => {
    setDraft(next);
    setError(onCommit(next));
  };
  const leave = () => {
    if (error !== null) {
      setDraft(value);
      setError(null);
    }
  };
  const shared = {
    id,
    value: draft,
    placeholder,
    maxLength,
    disabled,
    'aria-label': label,
    'aria-invalid': error !== null || undefined,
    'aria-describedby': error !== null || note ? noteId : undefined,
    'data-testid': testId,
    onBlur: leave,
    className: `${className ?? ''}${mono ? ' mono' : ''}`.trim() || undefined,
  };
  return (
    <>
      {multiline ? (
        <textarea {...shared} rows={rows} onChange={(e) => change(e.target.value)} />
      ) : (
        <input
          {...shared}
          type="text"
          inputMode={inputMode}
          onChange={(e) => change(e.target.value)}
        />
      )}
      {(error !== null || note) && (
        <p
          id={noteId}
          className="fe-note"
          data-tone={error !== null ? 'danger' : undefined}
          role={error !== null ? 'alert' : undefined}
        >
          {error ?? note}
        </p>
      )}
    </>
  );
}
