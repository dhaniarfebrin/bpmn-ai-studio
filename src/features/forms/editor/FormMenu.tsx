import { useState } from 'react';
import { Eye, EyeOff, MoreHorizontal, Sparkles, Trash2 } from 'lucide-react';
import { useT } from '@/i18n';
import { Popover } from '../Popover';
import { useFormsStore } from '../formsStore';

interface Props {
  hasForm: boolean;
  busy: boolean;
  onRegenerate: () => void;
  onRemove: () => void;
}

/** The ⋯ of the workspace header: regenerate, show or hide the keys, remove the form (asks first). */
export function FormMenu({ hasForm, busy, onRegenerate, onRemove }: Props) {
  const t = useT();
  const showKeys = useFormsStore((s) => s.showKeys);
  const setShowKeys = useFormsStore((s) => s.setShowKeys);
  const [confirm, setConfirm] = useState(false);
  return (
    <Popover
      className="fl-pill"
      trigger={({ open, toggle }) => (
        <button
          type="button"
          className="fl-btn icon"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={t('forms.menu.label')}
          title={t('forms.menu.label')}
          data-testid="form-menu"
          onClick={() => {
            setConfirm(false);
            toggle();
          }}
        >
          <MoreHorizontal size={16} strokeWidth={1.75} />
        </button>
      )}
    >
      {(close) => (
        <div className="fw-menu fw-menu-right fe-more" role="menu">
          <button
            type="button"
            role="menuitem"
            disabled={busy}
            onClick={() => {
              close();
              onRegenerate();
            }}
            data-testid="form-menu-regenerate"
          >
            <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" />
            {hasForm ? t('forms.generate.regenerate') : t('forms.generate.one')}
          </button>
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={showKeys}
            onClick={() => setShowKeys(!showKeys)}
            data-testid="form-menu-keys"
          >
            {showKeys ? (
              <EyeOff size={14} strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Eye size={14} strokeWidth={1.75} aria-hidden="true" />
            )}
            {showKeys ? t('forms.menu.hideKeys') : t('forms.menu.showKeys')}
          </button>
          {hasForm && (
            <>
              <div className="fe-menu-sep" />
              {confirm ? (
                <div className="fe-confirm" role="group" aria-label={t('forms.menu.removeConfirm')}>
                  <p>{t('forms.menu.removeConfirm')}</p>
                  <div>
                    <button type="button" className="fl-btn" onClick={() => setConfirm(false)}>
                      {t('common.cancel')}
                    </button>
                    <button
                      type="button"
                      className="fl-btn fe-danger-solid"
                      data-testid="form-remove-confirm"
                      onClick={() => {
                        close();
                        setConfirm(false);
                        onRemove();
                      }}
                    >
                      {t('forms.menu.remove')}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  className="fe-danger"
                  disabled={busy}
                  data-testid="form-remove"
                  onClick={() => setConfirm(true)}
                >
                  <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
                  {t('forms.menu.remove')}
                </button>
              )}
            </>
          )}
        </div>
      )}
    </Popover>
  );
}
