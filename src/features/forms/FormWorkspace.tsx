import { useEffect, useMemo, useRef } from 'react';
import type { ReactNode } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  Pencil,
  Sparkles,
  TriangleAlert,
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
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[role="dialog"]'))
        return;
      close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close]);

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
        <Pill>
          <div className="fl-seg fw-seg" role="group" aria-label={t('forms.ws.view')}>
            {(['overview', 'preview'] as WorkspaceView[]).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                data-testid={`form-view-${v}`}
                onClick={() => setView(v)}
              >
                {v === 'overview' ? (
                  <Pencil size={14} strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Eye size={14} strokeWidth={1.75} aria-hidden="true" />
                )}
                {t(v === 'overview' ? 'forms.ws.overview' : 'forms.ws.preview')}
              </button>
            ))}
          </div>
        </Pill>
        <button
          type="button"
          className="fl-btn primary fw-done"
          onClick={close}
          data-testid="form-done"
        >
          {t('forms.ws.done')}
        </button>
      </div>

      <div className="fw-paper-wrap" data-testid="form-paper-wrap">
        <FormPaper
          form={form}
          fallbackTitle={row.name || row.id}
          view={view}
          review={proposal ?? null}
          progress={row.progress}
          draft={draft}
          nameOf={nameOf}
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

      <FormInfoCard
        row={row}
        ctx={ctx}
        form={form}
        issues={issues}
        busy={busy}
        hasReview={review !== null}
        onRegenerate={() => void generate([row.id])}
      />
      <ReviewPill rows={rows} onRetry={() => void generate(gen?.taskIds)} />
    </div>
  );
}
