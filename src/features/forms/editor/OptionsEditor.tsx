import { useState } from 'react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { GripVertical, Plus, X } from 'lucide-react';
import { useT } from '@/i18n';
import { FORM_LIMITS, uniqueKey, type Field, type FieldOption } from '@/lib/forms/formSpec';
import { CommitInput } from './CommitInput';
import { Section } from './controls';
import { suggestKey } from './keySuggest';
import { parseOptionLines } from './optionLines';
import type { FieldPatch } from '@/lib/forms/formOps';

type Commit = (patch: FieldPatch, coalesce?: string) => string | null;

function Row({
  index,
  option,
  isDefault,
  count,
  field,
  commit,
}: {
  index: number;
  option: FieldOption;
  isDefault: boolean;
  count: number;
  field: Field;
  commit: Commit;
}) {
  const t = useT();
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: String(index) });
  const options = field.options ?? [];
  const radio = field.kind !== 'checklist';

  const replace = (next: FieldOption[], defaults: Field['defaultValue']) =>
    commit({ options: next, defaultValue: defaults }, `options:${field.id}`);
  const withOption = (patch: Partial<FieldOption>) =>
    options.map((o, i) => (i === index ? { ...o, ...patch } : o));

  /** Keeps the default pointing at an option that still exists after a change of value or removal. */
  const nextDefault = (oldValue: string, newValue: string | null): Field['defaultValue'] => {
    const d = field.defaultValue;
    if (Array.isArray(d)) {
      const list = d.flatMap((v) => (v === oldValue ? (newValue === null ? [] : [newValue]) : [v]));
      return list.length ? list : undefined;
    }
    if (d === oldValue) return newValue === null ? undefined : newValue;
    return d;
  };

  const toggleDefault = () => {
    const v = option.value;
    if (radio) return commit({ defaultValue: isDefault ? undefined : v }, `default:${field.id}`);
    const list = Array.isArray(field.defaultValue) ? field.defaultValue : [];
    const next = isDefault ? list.filter((x) => x !== v) : [...list, v];
    return commit({ defaultValue: next.length ? next : undefined }, `default:${field.id}`);
  };

  return (
    <div
      ref={setNodeRef}
      className="fe-opt"
      data-dragging={isDragging || undefined}
      data-testid="option-row"
      style={{
        transform: transform ? `translate3d(0, ${Math.round(transform.y)}px, 0)` : undefined,
        transition,
      }}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        className="fe-opt-grip"
        aria-label={t('forms.opt.drag', { name: option.label })}
      >
        <GripVertical size={14} strokeWidth={1.75} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="fe-opt-mark"
        data-kind={radio ? 'radio' : 'check'}
        aria-pressed={isDefault}
        aria-label={t('forms.opt.default', { name: option.label })}
        onClick={toggleDefault}
      />
      <div className="fe-opt-cell">
        <CommitInput
          className="fe-input fe-opt-label"
          value={option.label}
          label={t('forms.opt.label', { n: index + 1 })}
          maxLength={FORM_LIMITS.label}
          testId="option-label"
          onCommit={(label) => {
            if (!label.trim()) return t('forms.editor.err.options');
            // A value that was made from the label follows it until the user writes their own.
            const auto =
              option.value ===
              uniqueKey(
                suggestKey(option.label, 'option'),
                new Set(options.filter((_, i) => i !== index).map((o) => o.value))
              );
            const others = new Set(options.filter((_, i) => i !== index).map((o) => o.value));
            const value = auto
              ? uniqueKey(suggestKey(label, 'option').slice(0, FORM_LIMITS.optionValue), others)
              : option.value;
            return replace(withOption({ label, value }), nextDefault(option.value, value));
          }}
        />
      </div>
      <div className="fe-opt-cell">
        <CommitInput
          className="fe-input fe-opt-value"
          mono
          value={option.value}
          label={t('forms.opt.value', { n: index + 1 })}
          maxLength={FORM_LIMITS.optionValue}
          testId="option-value"
          onCommit={(value) => {
            if (!value.trim()) return t('forms.editor.err.options');
            return replace(withOption({ value }), nextDefault(option.value, value));
          }}
        />
      </div>
      <button
        type="button"
        className="fl-btn icon fe-opt-del"
        aria-label={t('forms.opt.remove', { name: option.label })}
        disabled={count <= 1}
        title={count <= 1 ? t('forms.opt.keepOne') : undefined}
        onClick={() =>
          replace(
            options.filter((_, i) => i !== index),
            nextDefault(option.value, null)
          )
        }
      >
        <X size={14} strokeWidth={1.75} />
      </button>
    </div>
  );
}

/** The options of a select, radio or checklist: reorder by drag, a marker for the default, add one, paste many. */
export function OptionsEditor({ field, commit }: { field: Field; commit: Commit }) {
  const t = useT();
  const options = field.options ?? [];
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );
  const defaults = Array.isArray(field.defaultValue)
    ? field.defaultValue
    : typeof field.defaultValue === 'string'
      ? [field.defaultValue]
      : [];

  const onEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    commit(
      { options: arrayMove(options, Number(e.active.id), Number(e.over.id)) },
      `options:${field.id}`
    );
  };
  const add = () => {
    const taken = new Set(options.map((o) => o.value));
    const label = t('forms.opt.newLabel', { n: options.length + 1 });
    const value = uniqueKey(`option${options.length + 1}`, taken);
    const err = commit({ options: [...options, { value, label }] }, `options:${field.id}`);
    setError(err);
  };
  const paste = () => {
    const parsed = parseOptionLines(
      text,
      options.map((o) => o.value)
    );
    if (parsed.length === 0) return setError(t('forms.opt.pasteEmpty'));
    const room = FORM_LIMITS.options - options.length;
    if (parsed.length > room) return setError(t('forms.opt.tooMany', { n: FORM_LIMITS.options }));
    const err = commit({ options: [...options, ...parsed] }, `options:${field.id}`);
    setError(err);
    if (!err) {
      setText('');
      setPasting(false);
    }
  };

  return (
    <Section
      title={t('forms.insp.options')}
      meta={t('forms.opt.meta', { n: options.length, d: defaults.length })}
      testId="inspector-options"
    >
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onEnd}>
        <SortableContext
          items={options.map((_, i) => String(i))}
          strategy={verticalListSortingStrategy}
        >
          <div className="fe-opts" role="list">
            {options.map((o, i) => (
              <Row
                key={i}
                index={i}
                option={o}
                isDefault={defaults.includes(o.value)}
                count={options.length}
                field={field}
                commit={commit}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>
      {error && (
        <p className="fe-note" data-tone="danger" role="alert">
          {error}
        </p>
      )}
      <div className="fe-opt-actions">
        <button
          type="button"
          className="fl-btn fe-dashed"
          onClick={add}
          disabled={options.length >= FORM_LIMITS.options}
          data-testid="option-add"
        >
          <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
          {t('forms.opt.add')}
        </button>
        <button
          type="button"
          className="fl-btn"
          aria-expanded={pasting}
          onClick={() => setPasting((p) => !p)}
        >
          {t('forms.opt.paste')}
        </button>
      </div>
      {pasting && (
        <div className="fe-paste">
          <textarea
            className="fe-input"
            rows={4}
            value={text}
            placeholder={t('forms.opt.pastePh')}
            aria-label={t('forms.opt.paste')}
            onChange={(e) => setText(e.target.value)}
          />
          <button type="button" className="fl-btn accent" onClick={paste}>
            {t('forms.opt.pasteApply')}
          </button>
        </div>
      )}
    </Section>
  );
}
