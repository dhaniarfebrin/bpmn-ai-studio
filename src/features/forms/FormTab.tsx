import { useMemo } from 'react';
import { Sparkles } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/i18n';
import { FormPreview } from './FormPreview';
import { FormsPanel } from './FormsPanel';
import { StatusBadge } from './StatusBadge';
import { useFormsStore } from './formsStore';
import { createBlankForm } from './editor/formEditor';
import { openForm, useGenerateForms } from './useFormsActions';
import { useCanvasSelection } from './useCanvasSelection';
import { useTaskRows, type TaskRow } from './taskRows';

function TaskForm({
  row,
  taskName,
}: {
  row: TaskRow;
  taskName: (id: string) => string | undefined;
}) {
  const t = useT();
  const form = useFormsStore((s) => s.forms[row.id]);
  const review = useFormsStore((s) => s.review);
  const gen = useFormsStore((s) => s.gen);
  const notice = useFormsStore((s) => s.notice);
  const isConfigured = useAppStore((s) => s.isConfigured);
  const generate = useGenerateForms();
  const hasProposal = !!review?.results[row.id];
  const writing = row.progress !== undefined;

  return (
    <div className="ft-pane" data-testid="form-tab" data-task={row.id}>
      <div className="ft-head">
        <span className="ft-step">{row.index}</span>
        <div className="ft-head-text">
          <span className="fl-title">{row.name || row.id}</span>
          <span className="fl-meta">
            {row.lane ? t('forms.filledBy', { lane: row.lane }) : t('forms.step', { n: row.index })}
          </span>
        </div>
        <StatusBadge status={row.status} progress={row.progress} />
      </div>

      {gen?.error && (
        <div className="ft-banner" data-tone="error" role="alert">
          <span>{t('forms.generate.error', { message: gen.error })}</span>
          <button type="button" className="fl-btn" onClick={() => void generate([row.id])}>
            {t('forms.generate.retry')}
          </button>
        </div>
      )}
      {notice && (
        <div className="ft-banner" data-tone="warn" role="status">
          {notice}
        </div>
      )}
      {hasProposal && (
        <div className="ft-banner" data-tone="ai">
          <span>{t('forms.task.reviewPending')}</span>
          <button type="button" className="fl-btn accent" onClick={() => openForm(row.id)}>
            {t('forms.task.reviewOpen')}
          </button>
        </div>
      )}
      {row.status === 'stale' && !writing && (
        <div className="ft-banner" data-tone="warn">
          <span>{t('forms.task.stale')}</span>
          <button type="button" className="fl-btn" onClick={() => void generate([row.id])}>
            {t('forms.generate.regenerate')}
          </button>
        </div>
      )}

      {form ? (
        <>
          <div className="ft-actions">
            <button
              type="button"
              className="fl-btn primary ft-btn-wide"
              onClick={() => openForm(row.id)}
            >
              {t('forms.task.open')}
            </button>
          </div>
          <FormPreview key={form.taskId} form={form} compact taskName={taskName} />
        </>
      ) : (
        !hasProposal && (
          <div className="ft-empty fl-nested" data-testid="form-empty">
            <b className="fl-title">{t('forms.task.noForm.title')}</b>
            <p>{t('forms.task.noForm.body')}</p>
            <button
              type="button"
              className="fl-btn accent"
              disabled={writing}
              title={isConfigured ? undefined : t('forms.generate.needsAi')}
              onClick={() => void generate([row.id])}
            >
              <Sparkles size={16} strokeWidth={1.75} />
              {t('forms.generate.one')}
            </button>
            <button
              type="button"
              className="fl-btn"
              disabled={writing}
              data-testid="form-tab-blank"
              onClick={() => {
                if (createBlankForm(row.id, row.name)) openForm(row.id);
              }}
            >
              {t('forms.editor.startBlank')}
            </button>
          </div>
        )
      )}
    </div>
  );
}

/** The content of the Form tab: the preview of the selected User Task, or the list of all of them. */
export function FormTab() {
  const t = useT();
  const selection = useCanvasSelection();
  const { rows, ctx } = useTaskRows();
  const taskName = useMemo(() => (id: string) => ctx?.byId.get(id)?.name, [ctx]);

  if (selection?.type === 'bpmn:UserTask') {
    const row = rows.find((r) => r.id === selection.id);
    if (row) return <TaskForm row={row} taskName={taskName} />;
    return (
      <div className="ft-pane">
        <p className="ft-hint">{t('forms.task.notSynced')}</p>
      </div>
    );
  }
  return <FormsPanel />;
}
