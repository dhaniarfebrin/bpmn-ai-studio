import type { ReactNode } from 'react';
import type { DraftTask } from '@/lib/forms/formDraft';
import type { MergeResult } from '@/lib/forms/formMerge';
import type { Field, FormSpec } from '@/lib/forms/formSpec';
import { t, useT } from '@/i18n';
import { FieldView } from './FormFields';
import {
  conditionLabeler,
  conditionValueLabeler,
  fieldCountText,
  fieldSpan,
  reviewMarks,
} from './formHelpers';
import { FormPreview } from './FormPreview';
import type { WorkspaceView } from './formsStore';
import { countFields } from './taskRows';

function Skeleton({ label }: { label?: string }) {
  return (
    <div className="ff-card ff-ghost" data-testid="form-skeleton" aria-hidden="true">
      <div className="ff-label-row">
        <span className="ff-label ff-ghost-label">{label ?? ''}</span>
        <span className="fl-meta">{t('forms.chip.drafting')}</span>
      </div>
      <div className="ff-shimmer" />
    </div>
  );
}

/** A field the model has written but the validator has not accepted yet. */
function GhostField({ draft }: { draft: { key?: string; kind?: string; label?: string } }) {
  return (
    <div className="ff-card ff-ghost" data-testid="form-ghost" data-field-key={draft.key}>
      <div className="ff-label-row">
        <span className="ff-label ff-ghost-label">{draft.label || draft.key || ''}</span>
        <span className="fl-meta">
          {[draft.kind, t('forms.chip.draft')].filter(Boolean).join(' · ')}
        </span>
      </div>
      <div className="ff-shimmer" />
    </div>
  );
}

interface FormPaperProps {
  /** The form shown: the stored one, or the proposal under review. */
  form: FormSpec | undefined;
  /** Used as the title when the form has none. */
  fallbackTitle: string;
  view: WorkspaceView;
  review?: MergeResult | null;
  /** The model is writing this task's form now (`draft` holds the ghost cards) or has it queued. */
  progress?: 'writing' | 'drafted' | 'queued';
  draft?: DraftTask | null;
  nameOf?: (taskId: string) => string | undefined;
  /** Shown instead of the fields when there is no form and nothing is being written. */
  empty?: ReactNode;
  /** The manual editor: replaces the title, the fields and the footer of the paper. */
  editor?: ReactNode;
}

/** The white paper of the form workspace: title, description, then the fields as cards, the preview or ghost cards. */
export function FormPaper({
  form,
  fallbackTitle,
  view,
  review,
  progress,
  draft,
  nameOf,
  empty,
  editor,
}: FormPaperProps) {
  useT();
  const writing = progress === 'writing' || progress === 'drafted';
  const queued = progress === 'queued';
  const title = form?.title || fallbackTitle;
  const labelOf = form ? conditionLabeler(form) : undefined;
  const valueOf = form ? conditionValueLabeler(form) : undefined;
  const marks = form && review ? reviewMarks(form, review) : undefined;
  const count = form ? countFields(form) : (draft?.fields.length ?? 0);

  return (
    <article
      className="fw-paper"
      data-testid="form-paper"
      data-view={view}
      aria-label={t('forms.ws.formLabel')}
    >
      <div className="fw-paper-meta">
        <span className="fl-overline">{t('forms.ws.formLabel')}</span>
        {(form || draft) && <span className="fl-chip muted ff-mini">{fieldCountText(count)}</span>}
      </div>
      {editor ? (
        editor
      ) : (
        <>
          <h2 className="fw-title">{title}</h2>
          {form?.description && <p className="fw-desc">{form.description}</p>}

          {form && view === 'preview' && !writing && !queued ? (
            <FormPreview key={form.taskId} form={form} taskName={nameOf} marks={marks} />
          ) : (
            <div className="ff-grid" data-testid="form-overview">
              {form?.fields.map((f: Field) => (
                <div key={f.id} className={fieldSpan(f, form.columns)}>
                  <FieldView
                    field={f}
                    mode="card"
                    showKey
                    conditionLabel={labelOf}
                    conditionValue={valueOf}
                    sourceName={f.sourceTaskId ? nameOf?.(f.sourceTaskId) : undefined}
                    mark={marks?.[f.id]}
                  />
                </div>
              ))}
              {review?.removed.map((f) => (
                <div
                  key={`removed-${f.id}`}
                  className="ff-w6 ff-removed"
                  data-testid="form-removed"
                >
                  <FieldView
                    field={f}
                    mode="card"
                    showKey
                    mark="removed"
                    conditionLabel={labelOf}
                    conditionValue={valueOf}
                  />
                </div>
              ))}
              {writing && (
                <>
                  {draft?.fields.map((d, i) => (
                    <div key={`${d.key ?? 'draft'}-${i}`} className="ff-w6">
                      <GhostField draft={d} />
                    </div>
                  ))}
                  {progress === 'writing' && (
                    <div className="ff-w6">
                      <Skeleton />
                    </div>
                  )}
                </>
              )}
              {queued && (
                <>
                  {[0, 1, 2].map((n) => (
                    <div key={n} className="ff-w6">
                      <Skeleton />
                    </div>
                  ))}
                  <p className="fl-meta ff-w6 ff-queued">{t('forms.ws.queued')}</p>
                </>
              )}
              {!form && !writing && !queued && empty}
            </div>
          )}
        </>
      )}
    </article>
  );
}
