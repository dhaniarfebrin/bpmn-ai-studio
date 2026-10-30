import { useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { checkBackupReminder, dismissBackupReminder } from '@/lib/backupReminder';
import { Notice } from '@/components/notices';
import { useT } from '@/i18n';

/** Non-blocking nudge to download a backup; the data lives only in this browser. */
export function BackupReminder({ onOpenDiagrams }: { onOpenDiagrams: () => void }) {
  const t = useT();
  const [show, setShow] = useState(() => checkBackupReminder());
  if (!show) return null;

  return (
    <Notice order={4}>
      <div
        role="status"
        data-testid="backup-reminder"
        className="flex w-full items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 shadow-md"
      >
        <div className="flex-1 space-y-2">
          <p>{t('backup.reminder')}</p>
          <Button size="sm" className="h-8" onClick={onOpenDiagrams}>
            {t('backup.open')}
          </Button>
        </div>
        <button
          type="button"
          onClick={() => {
            dismissBackupReminder();
            setShow(false);
          }}
          className="shrink-0 rounded p-1 hover:bg-amber-100"
          aria-label={t('common.dismiss')}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </Notice>
  );
}
