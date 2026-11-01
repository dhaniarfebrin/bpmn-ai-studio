import { Sparkles, TriangleAlert } from 'lucide-react';
import { useT } from '@/i18n';
import type { MessageKey } from '@/i18n';
import { applyReview, cancelGeneration, discardReview } from './formsGenerate';
import { useFormsStore } from './formsStore';
import type { TaskRow } from './taskRows';

/**
 * Bottom centre of the workspace: the one place that says what the AI is doing to the forms. While it writes: how
 * far it is, with Cancel. When it is done: what changed, with Discard and Apply. Nothing is stored before Apply.
 */
export function ReviewPill({ rows, onRetry }: { rows: TaskRow[]; onRetry: () => void }) {
  const t = useT();
  const gen = useFormsStore((s) => s.gen);
  const review = useFormsStore((s) => s.review);
  const notice = useFormsStore((s) => s.notice);
  const nameOf = (id: string) => rows.find((r) => r.id === id)?.name || id;

  let pill: React.ReactNode = null;
  if (gen?.error) {
    pill = (
      <div
        key="error"
        className="fl-pill fw-pill"
        data-tone="error"
        role="alert"
        data-testid="review-error"
      >
        <span className="fw-pill-text">
          <TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" />
          {t('forms.generate.error', { message: gen.error })}
        </span>
        <button type="button" className="fl-btn" onClick={onRetry}>
          {t('forms.generate.retry')}
        </button>
        <button
          type="button"
          className="fl-btn"
          onClick={() => useFormsStore.getState().setGen(null)}
        >
          {t('common.dismiss')}
        </button>
      </div>
    );
  } else if (gen) {
    const share = gen.tasksTotal > 0 ? Math.round((gen.tasksDone / gen.tasksTotal) * 100) : 0;
    pill = (
      <div
        key="writing"
        className="fl-pill fw-pill"
        data-writing="true"
        data-testid="review-writing"
        role="status"
      >
        <span className="fw-pill-text">
          <Sparkles
            size={16}
            strokeWidth={1.75}
            style={{ color: 'var(--accent)' }}
            aria-hidden="true"
          />
          <b>{t('forms.review.title')}</b>
          <span className="fl-meta" style={{ fontSize: 13 }}>
            {gen.phase === 'forms' || gen.phase === 'done'
              ? t('forms.review.writing', { done: gen.tasksDone, total: gen.tasksTotal })
              : t(`forms.review.phase.${gen.phase}` as MessageKey)}
          </span>
        </span>
        <span className="fw-bar" aria-hidden="true">
          <i style={{ width: `${share}%` }} />
        </span>
        <button type="button" className="fl-btn" onClick={cancelGeneration}>
          {t('forms.review.cancel')}
        </button>
      </div>
    );
  } else if (review) {
    const sum = Object.values(review.results).reduce(
      (n, r) => ({
        added: n.added + r.summary.added,
        updated: n.updated + r.summary.updated,
        removed: n.removed + r.summary.removed,
      }),
      { added: 0, updated: 0, removed: 0 }
    );
    const quiet = sum.added + sum.updated + sum.removed === 0;
    pill = (
      <div key="review" className="fl-pill fw-pill" data-testid="review-pill">
        <span className="fw-pill-text">
          <Sparkles
            size={16}
            strokeWidth={1.75}
            style={{ color: 'var(--accent)' }}
            aria-hidden="true"
          />
          <b>{t('forms.review.title')}</b>
          <span className="fl-meta" style={{ fontSize: 13 }}>
            {quiet ? t('forms.review.nothing') : t('forms.review.counts', sum)}
          </span>
        </span>
        <button
          type="button"
          className="fl-btn"
          data-testid="review-discard"
          onClick={discardReview}
        >
          {t('forms.review.discard')}
        </button>
        <button
          type="button"
          className="fl-btn accent"
          data-testid="review-apply"
          onClick={() => applyReview()}
        >
          {t('forms.review.apply')}
        </button>
      </div>
    );
  }

  const failed = review?.failed ?? [];
  const locked = review?.skipped ?? [];
  const lines = [
    failed.length > 0
      ? t('forms.review.failedTasks', { tasks: failed.map((f) => nameOf(f.taskId)).join(', ') })
      : '',
    locked.length > 0
      ? t('forms.review.skippedLocked', { tasks: locked.map((f) => nameOf(f.taskId)).join(', ') })
      : '',
    notice ?? '',
  ].filter(Boolean);
  if (!pill && lines.length === 0) return null;
  return (
    <div className="fw-review" data-testid="review-area">
      {lines.map((line) => (
        <p key={line} className="fw-note" role="status">
          {line}
        </p>
      ))}
      {pill}
    </div>
  );
}
