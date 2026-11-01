import { useMemo } from 'react';
import { ClipboardList, Sparkles } from 'lucide-react';
import type { FormContext } from '@/lib/forms/formContext';
import { isInputKind, type FormSpec } from '@/lib/forms/formSpec';
import type { FormIssue } from '@/lib/forms/formValidate';
import { useT } from '@/i18n';
import { issueText } from './formHelpers';
import { undoLastAi } from './formsGenerate';
import { useFormsStore } from './formsStore';
import type { TaskRow } from './taskRows';

export interface Props {
  row: TaskRow;
  ctx: FormContext;
  form: FormSpec | undefined;
  issues: FormIssue[];
  busy: boolean;
  hasReview: boolean;
  onRegenerate: () => void;
}

/** The right card of the workspace: where the task sits in the process, its variables and what needs a look. */
export function FormInfoCard({ row, ctx, form, issues, busy, hasReview, onRegenerate }: Props) {
  const t = useT();

  return (
    <aside
      className="fl-card fw-info"
      role="region"
      aria-label={t('forms.info.region')}
      data-testid="form-info"
    >
      <div className="fw-info-head">
        <span className="fw-info-tile">
          <ClipboardList size={18} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <div style={{ minWidth: 0 }}>
          <div className="fl-meta" style={{ fontSize: 11.5 }}>
            {t('forms.info.region')}
          </div>
          <div className="fl-title" style={{ lineHeight: 1.3 }}>
            {row.name || row.id}
          </div>
        </div>
      </div>
      <FormInfoSections
        row={row}
        ctx={ctx}
        form={form}
        issues={issues}
        busy={busy}
        hasReview={hasReview}
        onRegenerate={onRegenerate}
      />
    </aside>
  );
}

/** Where the task sits in the process, its variables, what needs a look and the AI actions: the body of the info card. */
export function FormInfoSections({ row, ctx, form, issues, busy, hasReview, onRegenerate }: Props) {
  const t = useT();
  const snapshots = useFormsStore((s) => s.snapshotCount);
  const task = ctx.byId.get(row.id);
  const names = (ids: string[]) =>
    ids.map((id) => ctx.byId.get(id)?.name || id).join(', ') || t('forms.info.none');
  const variables = useMemo(
    () => (form ? form.fields.filter((f) => isInputKind(f.kind) || f.kind === 'display') : []),
    [form]
  );
  return (
    <div className="fw-info-body">
      <section className="fw-sec">
        <h3>{t('forms.info.context')}</h3>
        <ul>
          <li>
            {t('forms.info.lane')}: <b>{row.lane || t('forms.info.none')}</b>
          </li>
          <li>
            {t('forms.info.after')}: {names(task?.upstream ?? [])}
          </li>
          <li>
            {t('forms.info.before')}: {names(task?.next ?? [])}
          </li>
          {task?.gateways.map((g) => (
            <li key={g.id}>
              {t('forms.info.gateway', {
                name: g.name || '?',
                branches: g.branches.map((b) => b.label).join(', '),
              })}
            </li>
          ))}
        </ul>
      </section>
      <section className="fw-sec">
        <h3>{t('forms.info.variables')}</h3>
        {variables.length === 0 ? (
          <p>{t('forms.info.none')}</p>
        ) : (
          <ul>
            {variables.map((f) => (
              <li key={f.id} className="fw-var">
                <code>{f.key}</code>
                <span>{f.kind}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="fw-sec" data-testid="form-issues">
        <h3>{t('forms.info.issues')}</h3>
        {issues.length === 0 ? (
          <p>{t('forms.info.noIssues')}</p>
        ) : (
          <ul>
            {issues.map((issue, i) => (
              <li key={`${issue.code}-${issue.fieldId ?? ''}-${i}`}>{issueText(issue)}</li>
            ))}
          </ul>
        )}
      </section>
      <section className="fw-sec">
        <h3>{t('forms.info.actions')}</h3>
        <button
          type="button"
          className="fl-btn fw-action"
          disabled={busy || hasReview}
          onClick={onRegenerate}
        >
          <Sparkles size={16} strokeWidth={1.75} />
          {t('forms.generate.regenerate')}
        </button>
        {snapshots > 0 && !hasReview && (
          <button
            type="button"
            className="fl-btn fw-action"
            disabled={busy}
            onClick={() => undoLastAi()}
          >
            {t('forms.task.undoAi')}
          </button>
        )}
        {form?.meta.model && (
          <p className="fl-meta" style={{ marginTop: 10 }}>
            {t('forms.info.generated', { model: form.meta.model })}
          </p>
        )}
      </section>
    </div>
  );
}
