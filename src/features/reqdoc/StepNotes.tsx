import { useState } from 'react';
import type { RichGraph } from '@/lib/richGraphSchema';
import { fieldsOf, type NoteField } from '@/lib/reqdoc/derive/noteFields';
import type { StepNotes as StepNotesRecord } from '@/lib/reqdoc/reqdocRecord';
import { useT } from '@/i18n';

/** One note field: typed freely, stored when the box loses focus or Enter is pressed. */
function NoteInput({
  testId,
  label,
  value,
  onCommit,
}: {
  testId: string;
  label: string;
  value: string;
  onCommit: (value: string) => void;
}) {
  const [text, setText] = useState(value);
  return (
    <label className="rd-field">
      <span className="fl-overline">{label}</span>
      <input
        className="fl-input rd-input"
        value={text}
        data-testid={testId}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => text !== value && onCommit(text)}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
    </label>
  );
}

/**
 * The Step notes panel of the rail: one fold per service, send or user task, with the fields that
 * type takes. What the analyst types here is stored in the requirements record, not in the diagram.
 */
export function StepNotesPanel({
  graph,
  notes,
  onChange,
}: {
  graph: RichGraph;
  notes: StepNotesRecord | undefined;
  onChange: (elementId: string, field: NoteField, value: string) => void;
}) {
  const t = useT();
  const steps = graph.elements.filter((e) => fieldsOf(e.type).length > 0);
  return (
    <>
      <div className="fl-overline rd-rail-title">{t('reqdoc.notes.title')}</div>
      <p className="rd-notes-hint">{t('reqdoc.notes.hint')}</p>
      {steps.length === 0 && <p className="rd-notes-hint">{t('reqdoc.notes.empty')}</p>}
      <div className="rd-notes" data-testid="rd-step-notes">
        {steps.map((el) => {
          const own = notes?.[el.id] ?? {};
          const filled = Object.keys(own).length;
          return (
            <details key={el.id} className="rd-note" data-testid={`rd-note-${el.id}`}>
              <summary>
                <span>{el.name || el.id}</span>
                {filled > 0 && <span className="rd-count">{t('reqdoc.notes.filled', { n: filled })}</span>}
              </summary>
              <div className="rd-fields">
                {fieldsOf(el.type).map((field) => (
                  <NoteInput
                    key={`${field}:${own[field] ?? ''}`}
                    testId={`rd-note-${el.id}-${field}`}
                    label={t(`reqdoc.notes.field.${field}`)}
                    value={own[field] ?? ''}
                    onCommit={(value) => onChange(el.id, field, value)}
                  />
                ))}
              </div>
            </details>
          );
        })}
      </div>
    </>
  );
}
