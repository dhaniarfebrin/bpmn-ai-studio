import { LayoutTemplate, Sparkles } from 'lucide-react';
import { useT } from '@/i18n';
import { FIELD_TEMPLATES } from './palette';

interface Props {
  /** The task has no form at all (the first action creates one), or it has one with no field yet. */
  hasForm: boolean;
  busy: boolean;
  onGenerate: () => void;
  onBlank: () => void;
  onTemplate: (templateId: string) => void;
}

/** What to do with a form that is not there or is still empty: the AI, a template, or fields from the left. */
export function EditorEmpty({ hasForm, busy, onGenerate, onBlank, onTemplate }: Props) {
  const t = useT();
  return (
    <div className="fe-empty" data-testid={hasForm ? 'form-blank' : 'form-empty'}>
      <b className="fl-title">
        {hasForm ? t('forms.editor.empty.title') : t('forms.ws.empty.title')}
      </b>
      <p>{hasForm ? t('forms.editor.empty.body') : t('forms.task.noForm.body')}</p>
      <div className="fe-empty-actions">
        <button
          type="button"
          className="fl-btn accent"
          disabled={busy}
          onClick={onGenerate}
          data-testid="form-generate"
        >
          <Sparkles size={16} strokeWidth={1.75} aria-hidden="true" />
          {t('forms.generate.one')}
        </button>
        {!hasForm && (
          <button
            type="button"
            className="fl-btn fe-outline"
            onClick={onBlank}
            data-testid="form-start-blank"
          >
            {t('forms.editor.startBlank')}
          </button>
        )}
      </div>
      <div className="fe-empty-tpl">
        <span className="fl-overline">{t('forms.editor.startTemplate')}</span>
        <div className="fe-empty-chips">
          {FIELD_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              className="fl-chip muted fe-chip-btn"
              onClick={() => onTemplate(tpl.id)}
              data-testid={`start-template-${tpl.id}`}
            >
              <LayoutTemplate size={14} strokeWidth={1.75} aria-hidden="true" />
              {t(tpl.label)}
            </button>
          ))}
        </div>
      </div>
      {hasForm && <p className="fl-meta fe-empty-hint">{t('forms.editor.empty.drag')}</p>}
    </div>
  );
}
