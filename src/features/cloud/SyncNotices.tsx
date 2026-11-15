import { useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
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
  if (!cloud || !status?.user || (!status.copied && !status.remoteUpdate)) return null;
  const { copied } = status;
  return (
    <div className="fixed bottom-4 left-1/2 z-50 flex w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 flex-col gap-2" role="status">
      {status.remoteUpdate && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3 text-sm shadow-lg" data-testid="cloud-remote-update">
          <span>{t('cloud.notice.remoteUpdate')}</span>
          <Button size="sm" onClick={() => cloud.engine.reloadNow()} data-testid="cloud-reload">
            {t('cloud.notice.reload')}
          </Button>
        </div>
      )}
      {copied && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3 text-sm shadow-lg" data-testid="cloud-copy-notice">
          <span>{t('cloud.notice.copied', { name: copied.name })}</span>
          <span className="flex shrink-0 gap-2">
            <Button
              size="sm"
              onClick={() => {
                cloud.engine.dismissCopied();
                setActiveDiagramId(copied.localId);
                openDiagram(copied.localId);
              }}
              data-testid="cloud-copy-open"
            >
              {t('common.open')}
            </Button>
            <Button size="sm" variant="outline" onClick={() => cloud.engine.dismissCopied()}>
              {t('cloud.notice.dismiss')}
            </Button>
          </span>
        </div>
      )}
    </div>
  );
}
