import { useEffect } from 'react';
import type { CompletionNotice } from '../types';
import { Button } from '@/components/ui/button';
import { NoticeCard } from '@/components/notices';
import { useT } from '@/i18n';

interface CompletionToastProps {
  notice: CompletionNotice | null;
  onDismiss: () => void;
  /** The Assistant is in view, so the toast does not repeat its reply. Defaults to true. */
  assistantOpen?: boolean;
  /** Brings the Assistant into view; the toast offers it when the Assistant is not. */
  onOpenAssistant?: () => void;
}

const AUTO_DISMISS_MS = 8000;

export function CompletionToast({ notice, onDismiss, assistantOpen = true, onOpenAssistant }: CompletionToastProps) {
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
  const tone = notice.kind === 'no-change' ? 'info' : 'success';
  // With the Assistant in view the reply is already there: say only what happened. With it out of view
  // the toast carries the reply and a way to open it.
  const showReply = !assistantOpen;

  return (
    <NoticeCard
      tone={tone}
      title={notice.title}
      testId="completion-toast"
      dismissLabel={t('chat.toastDismiss')}
      onDismiss={onDismiss}
      action={
        showReply && onOpenAssistant ? (
          <Button size="sm" variant="secondary" className="h-8 rounded-lg" onClick={onOpenAssistant}>
            {t('chat.toastView')}
          </Button>
        ) : undefined
      }
    >
      {showReply && notice.detail && <p className="line-clamp-3">{notice.detail}</p>}
    </NoticeCard>
  );
}
