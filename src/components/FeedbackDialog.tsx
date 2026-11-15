import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { copyText, getDiagnostics } from '@/lib/diagnostics';
import { buildFeedbackSummary } from '@/lib/feedbackSummary';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/i18n';
import { versionLabel } from '@/lib/appInfo';

type FeedbackDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  formUrl: string;
};

export function FeedbackDialog({ open, onOpenChange, formUrl }: FeedbackDialogProps) {
  const t = useT();
  const graph = useAppStore((state) => state.richGraph);
  const provider = useAppStore((state) => state.provider);
  const locale = useAppStore((state) => state.locale);
  const [message, setMessage] = useState('');
  const [includeDiagram, setIncludeDiagram] = useState(false);
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');

  const summary = useMemo(
    () =>
      open
        ? buildFeedbackSummary({
            message,
            includeDiagram,
            graph,
            diagnostics: getDiagnostics(),
            locale,
            provider,
            userAgent: navigator.userAgent,
            appVersion: versionLabel(),
          })
        : '',
    [open, message, includeDiagram, graph, locale, provider],
  );

  const submit = async () => {
    // Start the copy while this tab still has focus, and open the form inside the
    // click so popup blockers allow it.
    const copied = copyText(summary);
    window.open(formUrl, '_blank', 'noopener');
    setStatus((await copied) ? 'copied' : 'failed');
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setStatus('idle');
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('feedback.title')}</DialogTitle>
          <DialogDescription>{t('feedback.body')}</DialogDescription>
        </DialogHeader>
        <label className="block text-sm font-medium text-slate-700">
          {t('feedback.messageLabel')}
          <Textarea
            className="mt-1 min-h-20 text-sm"
            value={message}
            placeholder={t('feedback.messagePlaceholder')}
            onChange={(event) => setMessage(event.target.value)}
          />
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={includeDiagram}
            onChange={(event) => setIncludeDiagram(event.target.checked)}
          />
          {t('feedback.includeDiagram')}
        </label>
        <label className="block text-sm font-medium text-slate-700">
          {t('feedback.previewLabel')}
          <Textarea
            readOnly
            className="mt-1 h-32 font-mono text-xs text-slate-600"
            value={summary}
            aria-label={t('feedback.previewLabel')}
          />
        </label>
        {status !== 'idle' && (
          <p role="status" className={status === 'copied' ? 'text-sm text-emerald-700' : 'text-sm text-red-600'}>
            {t(status === 'copied' ? 'feedback.copied' : 'feedback.copyFailed')}
          </p>
        )}
        <DialogFooter>
          <Button onClick={submit}>{t('feedback.submit')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
