import { useEffect } from 'react';
import { CheckCircle2, Info, X } from 'lucide-react';
import type { CompletionNotice } from '../types';
import { useT } from '@/i18n';

interface CompletionToastProps {
  notice: CompletionNotice | null;
  onDismiss: () => void;
}

const AUTO_DISMISS_MS = 8000;

export function CompletionToast({ notice, onDismiss }: CompletionToastProps) {
  const t = useT();
  useEffect(() => {
    if (!notice) return;
    let timer: number | null = null;
    const schedule = () => {
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
      // Keep the notification and its tab-title marker until the user returns.
      if (!document.hidden) timer = window.setTimeout(onDismiss, AUTO_DISMISS_MS);
    };
    schedule();
    document.addEventListener('visibilitychange', schedule);
    return () => {
      document.removeEventListener('visibilitychange', schedule);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [notice, onDismiss]);

  // When the tab is hidden, put a dot in the title so a finished response is
  // visible from another tab. Restore the title on cleanup.
  useEffect(() => {
    if (!notice) return;
    const baseTitle = document.title;
    let marked = false;
    const updateTitle = () => {
      if (document.hidden) {
        document.title = `● ${notice.title}`;
        marked = true;
      } else if (marked) {
        document.title = baseTitle;
        marked = false;
      }
    };
    updateTitle();
    document.addEventListener('visibilitychange', updateTitle);
    return () => {
      document.removeEventListener('visibilitychange', updateTitle);
      if (marked) document.title = baseTitle;
    };
  }, [notice]);

  if (!notice) return null;
  // "Nothing changed" is not a success: no green check, a neutral info look.
  const neutral = notice.kind === 'no-change';

  return (
    <div
      role="status"
      aria-live="polite"
      className="absolute top-20 left-1/2 z-30 w-[min(520px,calc(100vw-2rem))] -translate-x-1/2"
    >
      <div
        className={`flex items-start gap-3 rounded-xl border bg-white px-4 py-3 shadow-lg ${neutral ? 'border-slate-200' : 'border-emerald-200'}`}
      >
        {neutral ? (
          <Info data-icon="info" className="mt-0.5 h-5 w-5 flex-shrink-0 text-slate-500" />
        ) : (
          <CheckCircle2 data-icon="success" className="mt-0.5 h-5 w-5 flex-shrink-0 text-emerald-600" />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-900">{notice.title}</p>
          {notice.detail && (
            <p className="mt-0.5 max-h-10 overflow-hidden text-xs leading-relaxed text-slate-600">
              {notice.detail}
            </p>
          )}
          <p className="mt-1 text-[11px] text-slate-400">{t('chat.toastHint')}</p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t('chat.toastDismiss')}
          className="flex-shrink-0 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
