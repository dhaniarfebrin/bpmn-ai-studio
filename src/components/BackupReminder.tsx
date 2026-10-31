import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { checkBackupReminder, dismissBackupReminder } from '@/lib/backupReminder';
import { Notice, NoticeCard } from '@/components/notices';
import { useT } from '@/i18n';

/** Non-blocking nudge to download a backup; the data lives only in this browser. */
export function BackupReminder({ onOpenDiagrams }: { onOpenDiagrams: () => void }) {
  const t = useT();
  const [show, setShow] = useState(() => checkBackupReminder());
  if (!show) return null;

  return (
    <Notice order={4}>
      <NoticeCard
        tone="info"
        title={t('backup.title')}
        testId="backup-reminder"
        dismissLabel={t('common.dismiss')}
        onDismiss={() => {
          dismissBackupReminder();
          setShow(false);
        }}
        action={
          <Button size="sm" className="h-8 rounded-lg" onClick={onOpenDiagrams}>
            {t('backup.open')}
          </Button>
        }
      >
        {t('backup.reminder')}
      </NoticeCard>
    </Notice>
  );
}
