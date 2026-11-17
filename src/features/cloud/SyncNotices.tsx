import { useState, useSyncExternalStore } from 'react';
import { Notice, NoticeAction, NoticeCard } from '@/components/notices';
import { useT } from '@/i18n';
import { openDiagram } from '@/lib/route';
import { setActiveDiagramId } from '@/lib/workspace';
import { getCloud } from './cloudRuntime';

/** Non-blocking notices of the sync engine: a conflict kept as a copy, and a remote change waiting for a reload. */
export function SyncNotices() {
  const t = useT();
  const cloud = getCloud();
  const status = useSyncExternalStore(
    (listener) => cloud?.engine.subscribe(listener) ?? (() => {}),
    () => cloud?.engine.getStatus() ?? null,
  );
  // Closing the remote-update notice only hides it; a later remote change shows it again.
  const [remoteHidden, setRemoteHidden] = useState(false);
  if (!status?.remoteUpdate && remoteHidden) setRemoteHidden(false);
  if (!cloud || !status?.user || (!status.copied && !status.remoteUpdate)) return null;
  const { copied } = status;
  return (
    <>
      {status.remoteUpdate && !remoteHidden && (
        <Notice order={9}>
          <NoticeCard
            tone="info"
            title={t('cloud.notice.remoteUpdate')}
            testId="cloud-remote-update"
            dismissLabel={t('cloud.notice.dismiss')}
            onDismiss={() => setRemoteHidden(true)}
            action={
              <NoticeAction onClick={() => cloud.engine.reloadNow()} testId="cloud-reload">
                {t('cloud.notice.reload')}
              </NoticeAction>
            }
          />
        </Notice>
      )}
      {copied && (
        <Notice order={10}>
          <NoticeCard
            tone="info"
            title={t('cloud.notice.copied', { name: copied.name })}
            testId="cloud-copy-notice"
            dismissLabel={t('cloud.notice.dismiss')}
            onDismiss={() => cloud.engine.dismissCopied()}
            action={
              <NoticeAction
                onClick={() => {
                  cloud.engine.dismissCopied();
                  setActiveDiagramId(copied.localId);
                  openDiagram(copied.localId);
                }}
                testId="cloud-copy-open"
              >
                {t('common.open')}
              </NoticeAction>
            }
          />
        </Notice>
      )}
    </>
  );
}
