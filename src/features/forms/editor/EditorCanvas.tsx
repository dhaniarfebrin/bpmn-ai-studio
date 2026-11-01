import { Fragment, useMemo } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { useDndContext, useDroppable } from '@dnd-kit/core';
import { useSortable } from '@dnd-kit/sortable';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  GripVertical,
  MoreHorizontal,
  Sparkles,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { useT } from '@/i18n';
import { updateForm } from '@/lib/forms/formOps';
import type { Field, FormSpec } from '@/lib/forms/formSpec';
import { validateForm, type FormIssue } from '@/lib/forms/formValidate';
import { FieldView } from '../FormFields';
import { conditionLabeler, conditionValueLabeler, fieldSpan, issueText } from '../formHelpers';
import { Popover } from '../Popover';
import { useFormsStore } from '../formsStore';
import { CommitInput } from './CommitInput';
import { EditorEmpty } from './EditorEmpty';
import { PAPER_DROP_ID, useEditorDrag } from './dragContext';
import { paletteItem } from './palette';
import { refusalText } from './refusal';
import type { useEditorActions } from './useEditorActions';

type Actions = ReturnType<typeof useEditorActions>;

const isTyping = (el: HTMLElement) =>
  /^(input|textarea|select)$/i.test(el.tagName) || el.isContentEditable;

interface CellProps {
  field: Field;
  index: number;
  count: number;
  selected: boolean;
  primary: boolean;
  selection: readonly string[];
  issue?: FormIssue;
  showKeys: boolean;
  labelOf: (cond: NonNullable<Field['showIf']>) => string;
  valueOf: (cond: NonNullable<Field['showIf']>, value: string | number) => string;
  sourceName?: string;
  columns?: 1 | 2;
  actions: Actions;
}

/** One field on the paper: the card as the viewer will see it, a handle, a toolbar, and the marks of a drag. */
function Cell({
  field,
  index,
  count,
  selected,
  primary,
  selection,
  issue,
  showKeys,
  labelOf,
  valueOf,
  sourceName,
  columns,
  actions,
}: CellProps) {
  const t = useT();
  const { drag, drop, warning } = useEditorDrag();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useSortable({
    id: field.id,
  });
  const partial = field.width === 'half' || field.width === 'third';
  const ghost = drag?.kind === 'field' && drag.group.includes(field.id);
  const dropSide = drag?.kind === 'field' && !ghost && drop?.overId === field.id ? drop.side : null;
  const targets = selected ? [...selection] : [field.id];

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (drag || isTyping(e.target as HTMLElement)) return;
    const mod = e.metaKey || e.ctrlKey;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      actions.remove(targets);
    } else if (mod && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      actions.duplicate(targets);
    } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      actions.moveBy(field.id, e.key === 'ArrowUp' ? -1 : 1);
    } else if (e.key === 'Escape' && selection.length > 0) {
      e.preventDefault();
      actions.clearSelection();
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !mod && !e.altKey) {
      const grips = [
        ...(e.currentTarget.closest('.fe-canvas')?.querySelectorAll<HTMLElement>('.fe-grip') ?? []),
      ];
      const at = grips.indexOf(e.currentTarget.querySelector<HTMLElement>('.fe-grip')!);
      const next = grips[at + (e.key === 'ArrowUp' ? -1 : 1)];
      if (next) {
        e.preventDefault();
        next.focus();
      }
    }
  };

  return (
    <div className={fieldSpan(field, columns)}>
      <div
        ref={setNodeRef}
        className="fe-cell"
        role="option"
        aria-selected={selected}
        tabIndex={-1}
        data-testid="form-field"
        data-field-id={field.id}
        data-field-key={field.key}
        data-selected={selected || undefined}
        data-primary={primary || undefined}
        data-ghost={ghost || isDragging || undefined}
        data-issue={issue?.severity}
        data-conditional={field.showIf ? 'true' : undefined}
        onClick={(e) =>
          actions.select(field.id, { range: e.shiftKey, toggle: e.metaKey || e.ctrlKey })
        }
        onKeyDown={onKeyDown}
      >
        {dropSide && (
          <span
            className="fe-drop"
            data-side={dropSide}
            data-axis={partial ? 'x' : 'y'}
            data-warn={warning ? 'true' : undefined}
            data-testid="form-drop-line"
          />
        )}
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          className="fe-grip"
          aria-label={t('forms.editor.drag', { name: field.label || t('forms.dnd.unnamed') })}
          data-testid="form-grip"
          onClick={(e) => e.stopPropagation()}
          onFocus={() => {
            if (!selection.includes(field.id))
              actions.select(field.id, { range: false, toggle: false });
          }}
        >
          <GripVertical size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
        <div
          className="fe-tools"
          role="toolbar"
          aria-label={t('forms.editor.tools')}
          onClick={(e) => e.stopPropagation()}
        >
          {field.origin === 'ai' && (
            <span className="fl-chip ai ff-mini">
              <Sparkles size={12} strokeWidth={1.75} aria-hidden="true" />
              {t('forms.status.ai')}
            </span>
          )}
          {field.edited && (
            <span className="fl-chip muted ff-mini fe-chip-flat">{t('forms.chip.edited')}</span>
          )}
          <button
            type="button"
            className="fl-btn icon"
            aria-label={t('forms.editor.duplicate')}
            title={t('forms.editor.duplicate')}
            onClick={() => actions.duplicate(targets)}
          >
            <Copy size={14} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className="fl-btn icon"
            aria-label={t('forms.editor.delete')}
            title={t('forms.editor.delete')}
            data-testid="form-field-delete"
            onClick={() => actions.remove(targets)}
          >
            <Trash2 size={14} strokeWidth={1.75} />
          </button>
          <Popover
            trigger={({ open, toggle }) => (
              <button
                type="button"
                className="fl-btn icon"
                aria-haspopup="menu"
                aria-expanded={open}
                aria-label={t('forms.editor.more')}
                title={t('forms.editor.more')}
                onClick={toggle}
              >
                <MoreHorizontal size={14} strokeWidth={1.75} />
              </button>
            )}
          >
            {(close) => (
              <div className="fw-menu fw-menu-right fe-more" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  disabled={index === 0}
                  onClick={() => {
                    actions.moveBy(field.id, -1);
                    close();
                  }}
                >
                  <ArrowUp size={14} strokeWidth={1.75} aria-hidden="true" />
                  {t('forms.editor.moveUp')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={index === count - 1}
                  onClick={() => {
                    actions.moveBy(field.id, 1);
                    close();
                  }}
                >
                  <ArrowDown size={14} strokeWidth={1.75} aria-hidden="true" />
                  {t('forms.editor.moveDown')}
                </button>
              </div>
            )}
          </Popover>
        </div>
        <FieldView
          field={field}
          mode="card"
          showKey={showKeys}
          conditionLabel={labelOf}
          conditionValue={valueOf}
          sourceName={sourceName}
        />
        {issue && (
          <p className="fe-issue" data-severity={issue.severity} role="note">
            <TriangleAlert size={14} strokeWidth={1.75} aria-hidden="true" />
            {issueText(issue)}
          </p>
        )}
      </div>
    </div>
  );
}

interface BodyProps {
  form: FormSpec | undefined;
  fallbackTitle: string;
  actions: Actions;
  nameOf: (taskId: string) => string | undefined;
  busy: boolean;
  onGenerate: () => void;
  onBlank: () => void;
  onTemplate: (templateId: string) => void;
}

/** The inside of the form paper while editing: title, the sortable fields, the empty state and the submit label. */
export function EditorBody({
  form,
  fallbackTitle,
  actions,
  nameOf,
  busy,
  onGenerate,
  onBlank,
  onTemplate,
}: BodyProps) {
  const t = useT();
  const selection = useFormsStore((s) => s.selection);
  const showKeys = useFormsStore((s) => s.showKeys);
  const { drag, drop, outside } = useEditorDrag();
  const { active } = useDndContext();
  const { setNodeRef, isOver } = useDroppable({ id: PAPER_DROP_ID });
  const issues = useMemo(() => (form ? validateForm(form) : []), [form]);
  const issueOf = useMemo(() => {
    const map = new Map<string, FormIssue>();
    for (const issue of issues)
      if (issue.fieldId && (!map.has(issue.fieldId) || issue.severity === 'error'))
        map.set(issue.fieldId, issue);
    return map;
  }, [issues]);
  const labelOf = useMemo(() => (form ? conditionLabeler(form) : () => ''), [form]);
  const valueOf = useMemo(() => (form ? conditionValueLabeler(form) : () => ''), [form]);
  const primary = selection[selection.length - 1];

  const placeholder: ReactNode = drag?.kind === 'palette' ? <Placeholder itemId={drag.id} /> : null;
  const fields = form?.fields ?? [];
  const empty = fields.length === 0;

  return (
    <div className="fe-body" ref={setNodeRef} data-over={isOver || undefined}>
      {form ? (
        <>
          <CommitInput
            className="fw-title-input"
            value={form.title ?? ''}
            placeholder={fallbackTitle}
            label={t('forms.editor.formTitle')}
            testId="form-title-input"
            maxLength={80}
            onCommit={(v) =>
              refusalText(
                actions.run((s) => updateForm(s, { title: v === '' ? undefined : v }), 'form:title')
              )
            }
          />
          <CommitInput
            multiline
            rows={1}
            className="fw-desc-input"
            value={form.description ?? ''}
            placeholder={t('forms.editor.descriptionPh')}
            label={t('forms.editor.description')}
            maxLength={300}
            onCommit={(v) =>
              refusalText(
                actions.run(
                  (s) => updateForm(s, { description: v === '' ? undefined : v }),
                  'form:description'
                )
              )
            }
          />
        </>
      ) : (
        <h2 className="fw-title">{fallbackTitle}</h2>
      )}

      <p className="fe-narrow-note">{t('forms.editor.narrow')}</p>
      <div
        className="fe-canvas ff-grid"
        role="listbox"
        aria-multiselectable="true"
        aria-label={t('forms.editor.fields')}
        data-testid="form-canvas"
        data-invalid={outside || undefined}
        data-dragging={active ? 'true' : undefined}
        onClick={(e) => {
          if (e.target === e.currentTarget) actions.clearSelection();
        }}
      >
        {fields.map((f, i) => (
          <Fragment key={f.id}>
            {placeholder && drop?.overId === f.id && drop.side === 'before' && placeholder}
            <Cell
              field={f}
              index={i}
              count={fields.length}
              selected={selection.includes(f.id)}
              primary={primary === f.id}
              selection={selection}
              issue={issueOf.get(f.id)}
              showKeys={showKeys}
              labelOf={labelOf}
              valueOf={valueOf}
              sourceName={f.sourceTaskId ? nameOf(f.sourceTaskId) : undefined}
              columns={form?.columns}
              actions={actions}
            />
            {placeholder && drop?.overId === f.id && drop.side === 'after' && placeholder}
          </Fragment>
        ))}
        {empty && placeholder && !drop?.overId && placeholder}
        {empty && !placeholder && (
          <div className="ff-w6">
            <EditorEmpty
              hasForm={!!form}
              busy={busy}
              onGenerate={onGenerate}
              onBlank={onBlank}
              onTemplate={onTemplate}
            />
          </div>
        )}
      </div>

      {form && !empty && (
        <div className="fe-foot">
          <CommitInput
            className="fe-submit-input"
            value={form.submitLabel ?? ''}
            placeholder={t('forms.preview.submit')}
            label={t('forms.editor.submitLabel')}
            maxLength={30}
            onCommit={(v) =>
              refusalText(
                actions.run(
                  (s) => updateForm(s, { submitLabel: v === '' ? undefined : v }),
                  'form:submit'
                )
              )
            }
          />
        </div>
      )}
    </div>
  );
}

/** The room a palette item will take once dropped: dashed, the height of a card. */
function Placeholder({ itemId }: { itemId: string }) {
  const t = useT();
  const item = paletteItem(itemId);
  const Icon = item?.icon;
  return (
    <div className="ff-w6">
      <div className="fe-placeholder" data-testid="form-placeholder">
        {Icon && <Icon size={16} strokeWidth={1.75} aria-hidden="true" />}
        {item ? t(item.label) : ''}
      </div>
    </div>
  );
}
