import { useEffect, useMemo, useRef } from 'react';
import type { ReactNode } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  Pencil,
  Play,
  Redo2,
  Sparkles,
  TriangleAlert,
  Undo2,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { checkForms } from '@/lib/forms/formConsistency';
import type { FormSpec } from '@/lib/forms/formSpec';
import { useT } from '@/i18n';
import { FormInfoCard } from './FormInfoCard';
import { issueText } from './formHelpers';
import { Popover } from './Popover';
import { FormPaper } from './FormPaper';
import { ReviewPill } from './ReviewPill';
import { StatusBadge } from './StatusBadge';
import { announceRemoved, deleteForm, historyFlags, restoreForm } from './editor/formEditor';
import { EditorBody } from './editor/EditorCanvas';
import { isEditorDragging } from './editor/dragContext';
import { EditorDnd } from './editor/EditorDnd';
import { FieldsPalette } from './editor/FieldsPalette';
import { FormInspector } from './editor/FormInspector';
import { FormMenu } from './editor/FormMenu';
import { useEditorActions } from './editor/useEditorActions';
import { useFormsStore, type WorkspaceView } from './formsStore';
import { editedFieldCount, useTaskRows } from './taskRows';
import { useGenerateForms } from './useFormsActions';
import './forms.css';

function Pill({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div className="fl-pill" role={label ? 'group' : undefined} aria-label={label}>
      {children}
    </div>
  );
}

/** The form workspace: the diagram fades out and the form paper takes the free area of the same canvas. */
export default function FormWorkspace() {
  const t = useT();
  const { rows, ctx } = useTaskRows();
  const activeId = useAppStore((s) => s.activeFormTaskId);
  const setActive = useAppStore((s) => s.setActiveFormTaskId);
  const forms = useFormsStore((s) => s.forms);
  const view = useFormsStore((s) => s.view);
  const setView = useFormsStore((s) => s.setView);
  const close = useFormsStore((s) => s.closeWorkspace);
  const gen = useFormsStore((s) => s.gen);
  const review = useFormsStore((s) => s.review);
  const generate = useGenerateForms();
  const rootRef = useRef<HTMLDivElement>(null);
  const histories = useFormsStore((s) => s.histories);
  const selection = useFormsStore((s) => s.selection);

  // The diagram yields: the top bar hides while the workspace has its own clusters. Focus comes back on close.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    document.documentElement.dataset.formMode = 'true';
    rootRef.current?.focus();
    return () => {
      delete document.documentElement.dataset.formMode;
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key !== 'Escape' ||
        e.defaultPrevented ||
        isEditorDragging() ||
        document.querySelector('[role="dialog"]')
      )
        return;
      close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close]);

  // The palette takes the Assistant's slot, as in the design: the Assistant folds to its pill while the workspace is
  // open (a click on "Ask AI" brings it back over the palette) and returns when the user is done.
  const assistantFolded = useRef(false);
  useEffect(() => {
    const app = useAppStore.getState();
    if (!app.assistantSheetCollapsed && window.innerWidth >= 1024) {
      assistantFolded.current = true;
      app.setAssistantSheetCollapsed(true);
    }
    return () => {
      if (assistantFolded.current && useAppStore.getState().assistantSheetCollapsed)
        useAppStore.getState().setAssistantSheetCollapsed(false);
    };
  }, []);

  const index = Math.max(
    0,
    rows.findIndex((r) => r.id === activeId)
  );
  const row = rows[index];
  const proposal = row ? review?.results[row.id] : undefined;
  const busy = gen !== null && !gen.error;
  const form: FormSpec | undefined =
    row && !row.progress ? (proposal?.spec ?? forms[row.id]) : undefined;
  const draft = row ? (gen?.draft.find((d) => d.taskId === row.id) ?? null) : null;
  const nameOf = useMemo(() => (id: string) => ctx?.byId.get(id)?.name, [ctx]);
  const actions = useEditorActions(row?.id ?? '', row?.name ?? '');
  // The selection belongs to the form it was made in.
  const rowId = row?.id;
  useEffect(() => {
    useFormsStore.getState().setSelection([]);
  }, [rowId]);
  const stored = row ? forms[row.id] : undefined;
  // Editing by hand: the stored form (or none yet), not under review, not being written, and in the Edit view.
  const editing =
    !!row && view === 'edit' && !proposal && !row.progress && !busy && review === null;
  const flags = row ? historyFlags(forms, histories, row.id) : { undo: false, redo: false };

  // Undo and redo from the keyboard, where a text box does not keep them for its own text.
  useEffect(() => {
    if (!editing || !row) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || document.querySelector('[role="dialog"]'))
        return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(input|textarea|select)$/i.test(el.tagName))) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) actions.undo();
      else if ((key === 'z' && e.shiftKey) || key === 'y') actions.redo();
      else return;
      e.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // `actions` is rebuilt every render; it only closes over the task id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, row?.id]);

  // Issues over the forms as they would be: the proposal where there is one, the stored form elsewhere.
  const issues = useMemo(() => {
    if (!ctx || !row) return [];
    const effective = ctx.taskIds
      .map((id) => review?.results[id]?.spec ?? forms[id])
      .filter((f): f is FormSpec => !!f);
    return checkForms(effective, ctx).filter((i) => i.taskId === row.id);
  }, [ctx, row, review, forms]);

  if (!ctx || !row) {
    return (
      <div
        className="fw-root"
        ref={rootRef}
        tabIndex={-1}
        role="region"
        aria-label={t('forms.ws.region')}
        data-testid="form-workspace"
      >
        <div className="fw-tl">
          <Pill>
            <button type="button" className="fl-btn" onClick={close}>
              <ArrowLeft size={16} strokeWidth={1.75} />
              {t('forms.ws.back')}
            </button>
          </Pill>
        </div>
      </div>
    );
  }

  const go = (to: number) => {
    const next = rows[to];
    if (next) setActive(next.id);
  };
  const edited = form ? editedFieldCount(form) : 0;
  const aiChip =
    proposal || form?.meta.generatedAt !== undefined
      ? edited > 0
        ? t('forms.chip.aiEdited', { n: edited })
        : t('forms.chip.ai')
      : null;

  return (
    <div
      className="fw-root"
      ref={rootRef}
      tabIndex={-1}
      role="region"
      aria-label={t('forms.ws.region')}
      data-testid="form-workspace"
      data-palette={view === 'edit' || undefined}
    >
      <EditorDnd
        form={editing ? stored : undefined}
        selection={selection}
        disabled={!editing}
        onReorder={(order) => void actions.reorder(order)}
        onAdd={(itemId, anchorId, side) => {
          const index = stored && anchorId ? stored.fields.findIndex((f) => f.id === anchorId) : -1;
          actions.addItem(
            itemId,
            index < 0 ? undefined : side === 'before' ? { index } : { afterId: anchorId! }
          );
        }}
        onPickUp={(id) => {
          if (!selection.includes(id)) actions.setSelection([id]);
        }}
      >
        <div className="fw-tl">
          <Pill>
            <button
              type="button"
              className="fl-btn"
              onClick={close}
              title={t('forms.ws.backTitle')}
              data-testid="form-back"
            >
              <ArrowLeft size={16} strokeWidth={1.75} />
              {t('forms.ws.back')}
            </button>
            <div className="fl-sep" aria-hidden="true" />
            <button
              type="button"
              className="fl-btn icon"
              aria-label={t('forms.ws.prev')}
              title={t('forms.ws.prev')}
              disabled={index === 0}
              onClick={() => go(index - 1)}
            >
              <ChevronLeft size={16} strokeWidth={1.75} />
            </button>
            <Popover
              trigger={({ open, toggle }) => (
                <button
                  type="button"
                  className="fl-btn fw-task-btn"
                  aria-haspopup="listbox"
                  aria-expanded={open}
                  aria-label={t('forms.ws.pickTask')}
                  data-testid="form-task-picker"
                  onClick={toggle}
                >
                  <span className="fw-step">{row.index}</span>
                  <span className="fw-task-text">
                    <b data-testid="form-task-name">{row.name || row.id}</b>
                    <span>
                      {row.lane
                        ? t('forms.ws.stepOf', { lane: row.lane, n: row.index, total: rows.length })
                        : t('forms.ws.stepOnly', { n: row.index, total: rows.length })}
                    </span>
                  </span>
                  <ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" />
                </button>
              )}
            >
              {(close) => (
                <div className="fw-menu" role="listbox" aria-label={t('forms.ws.pickTask')}>
                  {rows.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      role="option"
                      aria-selected={r.id === row.id}
                      aria-current={r.id === row.id}
                      onClick={() => {
                        setActive(r.id);
                        close();
                      }}
                    >
                      <span className="fw-step">{r.index}</span>
                      <span className="fw-menu-item-text">
                        {r.name || r.id}
                        {r.lane && <span>{r.lane}</span>}
                      </span>
                      <StatusBadge status={r.status} progress={r.progress} />
                    </button>
                  ))}
                </div>
              )}
            </Popover>
            <button
              type="button"
              className="fl-btn icon"
              aria-label={t('forms.ws.next')}
              title={t('forms.ws.next')}
              disabled={index === rows.length - 1}
              onClick={() => go(index + 1)}
            >
              <ChevronRight size={16} strokeWidth={1.75} />
            </button>
            {aiChip && (
              <span className="fl-chip ai" style={{ margin: '0 4px' }} data-testid="form-ai-chip">
                <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" />
                {aiChip}
              </span>
            )}
          </Pill>
        </div>

        <div className="fw-tr">
          {issues.length > 0 && (
            <Popover
              className="fl-pill"
              trigger={({ open, toggle }) => (
                <button
                  type="button"
                  className="fl-chip warn"
                  style={{ margin: '0 2px', border: 0, cursor: 'pointer' }}
                  aria-haspopup="true"
                  aria-expanded={open}
                  data-testid="form-issues-chip"
                  onClick={toggle}
                >
                  <TriangleAlert size={14} strokeWidth={1.75} aria-hidden="true" />
                  {issues.length === 1
                    ? t('forms.issues.one')
                    : t('forms.issues.other', { n: issues.length })}
                </button>
              )}
            >
              {() => (
                <div
                  className="fw-menu fw-menu-right"
                  role="group"
                  aria-label={t('forms.info.issues')}
                >
                  {issues.map((issue, i) => (
                    <div
                      key={`${issue.code}-${i}`}
                      className="fw-issue"
                      style={{ padding: '7px 8px' }}
                    >
                      {issueText(issue)}
                    </div>
                  ))}
                </div>
              )}
            </Popover>
          )}
          {view === 'edit' && (
            <Pill label={t('forms.editor.history')}>
              <button
                type="button"
                className="fl-btn icon"
                aria-label={t('forms.editor.undo')}
                title={t('forms.editor.undo')}
                disabled={!editing || !flags.undo}
                data-testid="form-undo"
                onClick={actions.undo}
              >
                <Undo2 size={16} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                className="fl-btn icon"
                aria-label={t('forms.editor.redo')}
                title={t('forms.editor.redo')}
                disabled={!editing || !flags.redo}
                data-testid="form-redo"
                onClick={actions.redo}
              >
                <Redo2 size={16} strokeWidth={1.75} />
              </button>
            </Pill>
          )}
          <Pill>
            <div className="fl-seg fw-seg" role="group" aria-label={t('forms.ws.view')}>
              {(['edit', 'preview'] as WorkspaceView[]).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={view === v}
                  data-testid={`form-view-${v}`}
                  onClick={() => setView(v)}
                >
                  {v === 'edit' ? (
                    <Pencil size={14} strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <Eye size={14} strokeWidth={1.75} aria-hidden="true" />
                  )}
                  {t(v === 'edit' ? 'forms.ws.edit' : 'forms.ws.preview')}
                </button>
              ))}
            </div>
          </Pill>
          <Pill>
            <button
              type="button"
              className="fl-btn"
              title={t('forms.walk.start.title')}
              data-testid="walk-start-ws"
              onClick={() => useFormsStore.getState().openWalk()}
            >
              <Play size={14} strokeWidth={1.75} aria-hidden="true" />
              {t('forms.walk.start')}
            </button>
          </Pill>
          <FormMenu
            hasForm={!!stored}
            busy={busy || review !== null}
            onRegenerate={() => void generate([row.id])}
            onRemove={() => {
              const removed = deleteForm(row.id);
              if (removed)
                announceRemoved(t('forms.editor.formRemoved'), () => void restoreForm(removed));
            }}
          />
          <button
            type="button"
            className="fl-btn primary fw-done"
            onClick={close}
            data-testid="form-done"
          >
            {t('forms.ws.done')}
          </button>
        </div>

        {view === 'edit' && (
          <FieldsPalette
            disabled={!editing}
            onAdd={(itemId) => actions.addItem(itemId)}
            onTemplate={(id) => actions.addTemplateById(id)}
          />
        )}

        <div
          className="fw-paper-wrap"
          data-testid="form-paper-wrap"
          onClick={(e) => {
            if (e.target === e.currentTarget) actions.clearSelection();
          }}
        >
          <FormPaper
            form={form}
            fallbackTitle={row.name || row.id}
            view={view}
            review={proposal ?? null}
            progress={row.progress}
            draft={draft}
            nameOf={nameOf}
            editor={
              editing ? (
                <EditorBody
                  form={stored}
                  fallbackTitle={row.name || row.id}
                  actions={actions}
                  nameOf={nameOf}
                  busy={busy}
                  onGenerate={() => void generate([row.id])}
                  onBlank={() => void actions.startBlank()}
                  onTemplate={(id) => actions.addTemplateById(id)}
                />
              ) : undefined
            }
            empty={
              <div className="fw-empty ff-w6" data-testid="form-empty">
                <b className="fl-title">{t('forms.ws.empty.title')}</b>
                <p>{t('forms.task.noForm.body')}</p>
                <button
                  type="button"
                  className="fl-btn accent"
                  disabled={busy}
                  onClick={() => void generate([row.id])}
                >
                  <Sparkles size={16} strokeWidth={1.75} />
                  {t('forms.generate.one')}
                </button>
              </div>
            }
          />
        </div>

        {editing && stored ? (
          <FormInspector
            row={row}
            ctx={ctx}
            form={stored}
            issues={issues}
            busy={busy}
            hasReview={review !== null}
            onRegenerate={() => void generate([row.id])}
            actions={actions}
            taskId={row.id}
          />
        ) : (
          <FormInfoCard
            row={row}
            ctx={ctx}
            form={form}
            issues={issues}
            busy={busy}
            hasReview={review !== null}
            onRegenerate={() => void generate([row.id])}
          />
        )}
      </EditorDnd>
      <ReviewPill rows={rows} onRetry={() => void generate(gen?.taskIds)} />
    </div>
  );
}
