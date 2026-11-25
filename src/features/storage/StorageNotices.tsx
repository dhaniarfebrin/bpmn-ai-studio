import { useState, useSyncExternalStore } from 'react';
import { Notice, NoticeAction, NoticeCard } from '@/components/notices';
import { useT } from '@/i18n';
import { downloadWorkspaceBackup } from '@/lib/backupReminder';
import { getMigrationReport } from '@/lib/storage/migrationReport';
import { getStorageHealth, subscribeStorageHealth, type StorageHealthReason } from '@/lib/storage/storageHealth';

const BODY = {
  'flush-error': 'storage.notice.flushError',
  quota: 'storage.notice.quota',
  closed: 'storage.notice.closed',
} as const;

/** One info card per boot, when the migration kept a copy of a diagram or restored from the localStorage copy. */
function MigrationNotice() {
  const t = useT();
  const [report] = useState(getMigrationReport);
  const [open, setOpen] = useState(true);
  if (!open || report === null || (report.copies.length === 0 && !report.restored)) return null;
  const bodies = [
    ...(report.copies.length > 0 ? [t('storage.migrate.copiesBody', { names: report.copies.map((copy) => copy.name).join(', ') })] : []),
    ...(report.restored ? [t('storage.migrate.restoredBody')] : []),
  ];
  return (
    <Notice order={1}>
      <NoticeCard
        tone="info"
        role="status"
        title={t(report.copies.length > 0 ? 'storage.migrate.copiesTitle' : 'storage.migrate.restoredTitle')}
        testId="storage-migrate-notice"
        dismissLabel={t('common.dismiss')}
        onDismiss={() => setOpen(false)}
      >
        {bodies.join(' ')}
      </NoticeCard>
    </Notice>
  );
}

/** Shown only when the IndexedDB port cannot save (`failed`); `degraded` heals by itself and stays a Diagnostics line. */
export function StorageNotices() {
  const t = useT();
  const health = useSyncExternalStore(subscribeStorageHealth, getStorageHealth);
  const shown: StorageHealthReason | null = health.state === 'failed' ? (health.reason ?? 'flush-error') : null;
  // Closing hides it until the reason changes or storage recovers.
  const [hidden, setHidden] = useState<StorageHealthReason | null>(null);
  if (hidden !== null && hidden !== shown) setHidden(null);
  if (shown === null || hidden === shown) return <MigrationNotice />;
  return (
    <>
      <MigrationNotice />
      <Notice order={0}>
        <NoticeCard
          tone="error"
          role="alert"
          title={t('storage.notice.title')}
          testId={`storage-notice-${shown}`}
          dismissLabel={t('common.dismiss')}
          onDismiss={() => setHidden(shown)}
          action={
            shown === 'closed' ? (
              <NoticeAction onClick={() => window.location.reload()} testId="storage-reload">
                {t('common.reload')}
              </NoticeAction>
            ) : (
              <NoticeAction onClick={() => downloadWorkspaceBackup()} testId="storage-backup">
                {t('workspace.downloadBackup')}
              </NoticeAction>
            )
          }
        >
          {t(BODY[shown])}
        </NoticeCard>
      </Notice>
    </>
  );
}
