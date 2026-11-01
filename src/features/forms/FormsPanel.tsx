import { Play, Sparkles } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/i18n';
import { StatusBadge } from './StatusBadge';
import { cancelGeneration, undoLastAi } from './formsGenerate';
import { useFormsStore } from './formsStore';
import { openForm, useGenerateForms } from './useFormsActions';
import { useSelectTask } from './useCanvasSelection';
import { useTaskRows } from './taskRows';

/** The User Tasks of the diagram in flow order with the status of each form, and the button that writes them all. */
export function FormsPanel() {
  const t = useT();
  const { rows } = useTaskRows();
  const graph = useAppStore((s) => s.richGraph);
  const isConfigured = useAppStore((s) => s.isConfigured);
  const gen = useFormsStore((s) => s.gen);
  const review = useFormsStore((s) => s.review);
  const notice = useFormsStore((s) => s.notice);
  const snapshots = useFormsStore((s) => s.snapshotCount);
  const generate = useGenerateForms();
  const select = useSelectTask();
  const busy = gen !== null && !gen.error;
  const missing = rows.filter((r) => r.status === 'none');
  const generateIds = missing.length > 0 ? missing.map((r) => r.id) : undefined;
  const count = missing.length > 0 ? missing.length : rows.length;
  const firstWithReview = review?.order[0];

  return (
    <div className="ft-pane" data-testid="forms-panel">
      <div className="ft-head">
        <span className="ft-step" aria-hidden="true">
          <Sparkles size={16} strokeWidth={1.75} />
        </span>
        <div className="ft-head-text">
          <span className="fl-title">{t('forms.panel.title')}</span>
          <span className="fl-meta">{rows.length > 0 ? t('forms.panel.hint') : ''}</span>
        </div>
      </div>

      {rows.length > 0 && (
        <button
          type="button"
          className="fl-btn ft-btn-wide ft-walk"
          title={t('forms.walk.start.title')}
          data-testid="walk-start"
          onClick={() => useFormsStore.getState().openWalk()}
        >
          <Play size={14} strokeWidth={1.75} aria-hidden="true" />
          {t('forms.walk.start')}
        </button>
      )}
      {!graph && <p className="ft-hint">{t('forms.panel.noGraph')}</p>}
      {graph && rows.length === 0 && <p className="ft-hint">{t('forms.panel.noTasks')}</p>}

      {review && firstWithReview && (
        <div className="ft-banner" data-tone="ai" data-testid="forms-review-banner">
          <span>{t('forms.task.reviewPending')}</span>
          <button type="button" className="fl-btn accent" onClick={() => openForm(firstWithReview)}>
            {t('forms.task.reviewOpen')}
          </button>
        </div>
      )}
      {gen?.error && (
        <div className="ft-banner" data-tone="error" role="alert" data-testid="forms-error">
          <span>{t('forms.generate.error', { message: gen.error })}</span>
          <button type="button" className="fl-btn" onClick={() => void generate(generateIds)}>
            {t('forms.generate.retry')}
          </button>
        </div>
      )}
      {notice && (
        <div className="ft-banner" data-tone="warn" role="status">
          {notice}
        </div>
      )}

      {rows.length > 0 && (
        <>
          <ul className="ft-list" aria-label={t('forms.panel.title')}>
            {rows.map((row) => (
              <li key={row.id}>
                <button
                  type="button"
                  className="ft-row"
                  data-progress={row.progress}
                  data-testid="forms-row"
                  onClick={() => select(row.id)}
                >
                  <span className="ft-row-no">{row.index}</span>
                  <span className="ft-row-text">
                    <b>{row.name || row.id}</b>
                    {row.lane && <span className="fl-meta">{row.lane}</span>}
                  </span>
                  <StatusBadge status={row.status} progress={row.progress} />
                </button>
              </li>
            ))}
          </ul>
          <div className="ft-actions">
            {busy ? (
              <button type="button" className="fl-btn ft-btn-wide" onClick={cancelGeneration}>
                {t('forms.review.cancel')}
              </button>
            ) : (
              <button
                type="button"
                className="fl-btn accent ft-btn-wide"
                data-testid="forms-generate-all"
                disabled={!!review}
                title={isConfigured ? undefined : t('forms.generate.needsAi')}
                onClick={() => void generate(generateIds)}
              >
                <Sparkles size={16} strokeWidth={1.75} />
                {t('forms.generate.all', { n: count })}
              </button>
            )}
          </div>
          {snapshots > 0 && !busy && !review && (
            <button type="button" className="fl-btn" onClick={() => undoLastAi()}>
              {t('forms.task.undoAi')}
            </button>
          )}
        </>
      )}
    </div>
  );
}
