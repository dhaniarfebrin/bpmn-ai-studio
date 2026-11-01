import { useEffect, useMemo } from 'react';
import { Copy, Settings2, Trash2, X } from 'lucide-react';
import { useT } from '@/i18n';
import { updateForm } from '@/lib/forms/formOps';
import { dependentsOf } from '@/lib/forms/formConditions';
import { isInputKind, type FormSpec } from '@/lib/forms/formSpec';
import type { FormIssue } from '@/lib/forms/formValidate';
import { FormInfoSections, type Props as InfoProps } from '../FormInfoCard';
import { useFormsStore } from '../formsStore';
import { CommitInput } from './CommitInput';
import { Row, Section, Segmented, Toggle } from './controls';
import { FieldInspector, type SourceChoice, type UsedIn } from './FieldInspector';
import { pruneSelection } from './selection';
import { refusalText } from './refusal';
import type { useEditorActions } from './useEditorActions';

type Actions = ReturnType<typeof useEditorActions>;

interface Props extends Omit<InfoProps, 'form'> {
  form: FormSpec;
  actions: Actions;
  taskId: string;
  /** Under 1280px the card is a drawer over the paper and only shows while something is selected. */
  issues: FormIssue[];
}

function FormSettings({
  form,
  actions,
  fallbackTitle,
}: {
  form: FormSpec;
  actions: Actions;
  fallbackTitle: string;
}) {
  const t = useT();
  const set = (patch: Parameters<typeof updateForm>[1], coalesce: string) =>
    refusalText(actions.run((s) => updateForm(s, patch), coalesce));
  return (
    <>
      <Section title={t('forms.settings.form')} testId="form-settings">
        <Row label={t('forms.editor.formTitle')}>
          <CommitInput
            className="fe-input"
            label={t('forms.editor.formTitle')}
            placeholder={fallbackTitle}
            testId="settings-title"
            maxLength={80}
            value={form.title ?? ''}
            onCommit={(v) => set({ title: v === '' ? undefined : v }, 'form:title')}
          />
        </Row>
        <Row label={t('forms.editor.description')} hint={t('forms.insp.optional')}>
          <CommitInput
            multiline
            rows={3}
            className="fe-input"
            label={t('forms.editor.description')}
            maxLength={300}
            value={form.description ?? ''}
            onCommit={(v) => set({ description: v === '' ? undefined : v }, 'form:description')}
          />
        </Row>
        <Row label={t('forms.editor.submitLabel')}>
          <CommitInput
            className="fe-input"
            label={t('forms.editor.submitLabel')}
            placeholder={t('forms.preview.submit')}
            maxLength={30}
            value={form.submitLabel ?? ''}
            onCommit={(v) => set({ submitLabel: v === '' ? undefined : v }, 'form:submit')}
          />
        </Row>
        <Row label={t('forms.settings.columns')}>
          <Segmented
            label={t('forms.settings.columns')}
            testId="settings-columns"
            value={form.columns ?? 1}
            options={[
              { value: 1 as 1 | 2, label: t('forms.settings.columns.one') },
              { value: 2 as 1 | 2, label: t('forms.settings.columns.two') },
            ]}
            onChange={(columns) =>
              void set({ columns: columns === 1 ? undefined : columns }, 'form:columns')
            }
          />
          <p className="fe-note">{t('forms.settings.columns.hint')}</p>
        </Row>
        <Toggle
          label={t('forms.settings.lock')}
          hint={t('forms.settings.lock.hint')}
          checked={!!form.meta.locked}
          onChange={(on) => void set({ locked: on }, 'form:locked')}
          testId="settings-lock"
        />
      </Section>
    </>
  );
}

function Multi({ form, ids, actions }: { form: FormSpec; ids: string[]; actions: Actions }) {
  const t = useT();
  const chosen = form.fields.filter((f) => ids.includes(f.id));
  const inputs = chosen.filter((f) => isInputKind(f.kind));
  const required = inputs.filter((f) => f.required).length;
  const widths = new Set(chosen.map((f) => f.width ?? 'full'));
  return (
    <>
      <div className="fe-insp-head">
        <span className="fe-insp-tile fe-insp-count">{chosen.length}</span>
        <div className="fe-insp-title">
          <span className="fl-meta">{t('forms.multi.title')}</span>
          <span className="fl-title" data-testid="inspector-title">
            {t('forms.multi.count', { n: chosen.length })}
          </span>
        </div>
        <button
          type="button"
          className="fl-btn icon"
          aria-label={t('forms.multi.clear')}
          title={t('forms.multi.clear')}
          onClick={actions.clearSelection}
        >
          <X size={16} strokeWidth={1.75} />
        </button>
      </div>
      <div className="fe-insp-body" data-testid="inspector-multi">
        <Section title={t('forms.multi.change')}>
          {inputs.length > 0 && (
            <Toggle
              label={t('forms.insp.required')}
              hint={
                required > 0 && required < inputs.length
                  ? t('forms.multi.mixed', { n: required, total: inputs.length })
                  : undefined
              }
              checked={required === inputs.length}
              mixed={required > 0 && required < inputs.length}
              onChange={(on) => actions.setRequired(ids, on)}
              testId="multi-required"
            />
          )}
          <Row label={t('forms.insp.width')}>
            <Segmented
              label={t('forms.insp.width')}
              testId="multi-width"
              value={widths.size === 1 ? [...widths][0] : undefined}
              options={[
                { value: 'full', label: t('forms.insp.width.full') },
                { value: 'half', label: '½', title: t('forms.insp.width.half') },
                { value: 'third', label: '⅓', title: t('forms.insp.width.third') },
              ]}
              onChange={(w) => actions.setWidth(ids, w)}
            />
          </Row>
          <div className="fe-multi-actions">
            <button
              type="button"
              className="fl-btn fe-outline"
              data-testid="multi-duplicate"
              onClick={() => actions.duplicate(ids)}
            >
              <Copy size={14} strokeWidth={1.75} aria-hidden="true" />
              {t('forms.editor.duplicate')}
            </button>
            <button
              type="button"
              className="fl-btn fe-outline fe-danger"
              data-testid="multi-delete"
              onClick={() => actions.remove(ids)}
            >
              <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
              {t('forms.editor.delete')}
            </button>
          </div>
        </Section>
      </div>
    </>
  );
}

/** The right card of the editor: the form's settings, the selected field, or several selected fields. */
export function FormInspector({
  row,
  ctx,
  form,
  issues,
  busy,
  hasReview,
  onRegenerate,
  actions,
  taskId,
}: Props) {
  const t = useT();
  const selection = useFormsStore((s) => s.selection);
  const forms = useFormsStore((s) => s.forms);
  const order = useMemo(() => form.fields.map((f) => f.id), [form]);

  // A field that was deleted, or undone away, leaves the selection.
  useEffect(() => {
    const kept = pruneSelection(selection, order);
    if (kept !== selection) actions.setSelection([...kept]);
  }, [selection, order, actions]);

  const chosen = selection.filter((id) => order.includes(id));
  const field = chosen.length === 1 ? form.fields.find((f) => f.id === chosen[0]) : undefined;

  const usedIn = useMemo((): UsedIn[] => {
    if (!field) return [];
    const here = dependentsOf(form.fields, field.key).map((f) => ({
      text: t('forms.insp.key.usedIn.field', { label: f.label || f.key }),
    }));
    const elsewhere = Object.values(forms)
      .filter((f) => f.taskId !== taskId)
      .filter((f) =>
        f.fields.some(
          (d) => d.kind === 'display' && d.sourceTaskId === taskId && d.key === field.key
        )
      )
      .map((f) => ({ text: ctx.byId.get(f.taskId)?.name || f.taskId, elsewhere: true }));
    return [...here, ...elsewhere];
  }, [field, form.fields, forms, taskId, ctx, t]);

  const sources = useMemo((): SourceChoice[] => {
    return (ctx.ancestors[taskId] ?? [])
      .filter((id) => forms[id])
      .map((id) => ({
        taskId: id,
        taskName: ctx.byId.get(id)?.name ?? id,
        fields: forms[id].fields.filter((f) => isInputKind(f.kind) && f.kind !== 'file'),
      }))
      .filter((s) => s.fields.length > 0);
  }, [ctx, forms, taskId]);

  return (
    <aside
      className="fl-card fw-info fe-inspector"
      role="region"
      aria-label={t('forms.insp.region')}
      data-testid="form-info"
      data-selected={chosen.length > 0 || undefined}
    >
      {field ? (
        <FieldInspector
          key={field.id}
          field={field}
          form={form}
          actions={actions}
          issues={issues}
          usedIn={usedIn}
          sources={sources}
        />
      ) : chosen.length > 1 ? (
        <Multi form={form} ids={chosen} actions={actions} />
      ) : (
        <>
          <div className="fe-insp-head">
            <span className="fe-insp-tile">
              <Settings2 size={18} strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div className="fe-insp-title">
              <span className="fl-meta">{t('forms.settings.title')}</span>
              <span className="fl-title">{row.name || row.id}</span>
            </div>
          </div>
          <div className="fe-insp-body" data-testid="inspector-settings">
            <FormSettings form={form} actions={actions} fallbackTitle={row.name || row.id} />
            <FormInfoSections
              row={row}
              ctx={ctx}
              form={form}
              issues={issues}
              busy={busy}
              hasReview={hasReview}
              onRegenerate={onRegenerate}
            />
          </div>
        </>
      )}
    </aside>
  );
}
