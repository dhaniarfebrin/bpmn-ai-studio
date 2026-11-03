import { lazy, Suspense, useEffect } from 'react';
import { Notice, NoticeAction, NoticeCard } from '@/components/notices';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useT } from '@/i18n';
import { useDmnStore } from './dmnStore';
import './dmn.css';

// The workspace (and with it dmn-js) loads when the first decision table is opened.
const DmnWorkspace = lazy(() => import('./DmnWorkspace'));

const NOTICE_MS = 6000;
const REMOVED_MS = 9000;

/**
 * Everything the decisions feature does without being asked, mounted once inside the canvas: loads the stored
 * decisions, shows the notices (import result, a decision deleted while tasks link to it), asks before an
 * import replaces decisions, and shows the workspace.
 */
export function DmnHost() {
  const t = useT();
  const open = useDmnStore((s) => s.workspaceOpen);
  const notice = useDmnStore((s) => s.notice);
  const removed = useDmnStore((s) => s.removed);
  const pending = useDmnStore((s) => s.pendingImport);
  const offer = useDmnStore((s) => s.offer);
  const confirmDelete = useDmnStore((s) => s.confirmDelete);
  const decisionCount = useDmnStore((s) => s.count);

  useEffect(() => {
    useDmnStore.getState().reload();
  }, []);

  useEffect(() => {
    if (!notice || notice.tone === 'error' || notice.tone === 'warning') return;
    const timer = window.setTimeout(() => useDmnStore.getState().setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!removed) return;
    const timer = window.setTimeout(() => useDmnStore.getState().setRemoved(null), REMOVED_MS);
    return () => window.clearTimeout(timer);
  }, [removed]);

  const dismissNotice = () => useDmnStore.getState().setNotice(null);

  const deleteAll = async () => {
    const store = useDmnStore.getState();
    store.setConfirmDelete(false);
    const files = await import('./dmnFiles');
    await files.deleteAllDecisions();
    useDmnStore.getState().closeWorkspace();
    useDmnStore.getState().setRemoved({
      text: t('dmn.delete.undoText'),
      undo: () => void files.undoAiChange(),
    });
  };

  return (
    <>
      {notice && (
        <Notice order={6}>
          <NoticeCard
            tone={notice.tone}
            testId="dmn-notice"
            title={notice.text}
            dismissLabel={t('common.dismiss')}
            onDismiss={dismissNotice}
            role={notice.tone === 'error' ? 'alert' : 'status'}
            action={
              notice.action && (
                <NoticeAction
                  onClick={() => {
                    notice.action?.run();
                    dismissNotice();
                  }}
                >
                  {notice.action.label}
                </NoticeAction>
              )
            }
          >
            {notice.body}
          </NoticeCard>
        </Notice>
      )}
      {removed && (
        <Notice order={7}>
          <NoticeCard
            tone="warning"
            testId="dmn-removed"
            title={removed.text}
            dismissLabel={t('common.dismiss')}
            onDismiss={() => useDmnStore.getState().setRemoved(null)}
            action={
              <NoticeAction
                onClick={() => {
                  removed.undo();
                  useDmnStore.getState().setRemoved(null);
                }}
              >
                {t('dmn.ws.undo')}
              </NoticeAction>
            }
          />
        </Notice>
      )}
      {offer && (
        <Notice order={8}>
          <NoticeCard
            tone="info"
            testId="dmn-offer"
            title={t(offer.steps.length === 1 ? 'dmn.offer.title.one' : 'dmn.offer.title.other', { n: offer.steps.length })}
            dismissLabel={t('common.dismiss')}
            onDismiss={() => useDmnStore.getState().setOffer(null)}
            action={
              <NoticeAction onClick={offer.run}>
                {t('dmn.offer.create')}
              </NoticeAction>
            }
          >
            {offer.steps.map((step) => step.name).join(', ')}
          </NoticeCard>
        </Notice>
      )}
      <Dialog open={pending !== null} onOpenChange={(next) => !next && useDmnStore.getState().setPendingImport(null)}>
        <DialogContent className="sm:max-w-md" data-testid="dmn-replace-dialog">
          <DialogHeader>
            <DialogTitle>{t('dmn.replace.title')}</DialogTitle>
            <DialogDescription>
              {pending
                ? t(pending.current === 1 ? 'dmn.replace.body.one' : 'dmn.replace.body', {
                    n: pending.current,
                    file: pending.fileName,
                    incoming: pending.incoming,
                  })
                : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-4 flex justify-end gap-2 sm:justify-end">
            <Button variant="outline" onClick={() => useDmnStore.getState().setPendingImport(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              data-testid="dmn-replace-confirm"
              onClick={() => void import('./dmnFiles').then((m) => m.confirmPendingImport())}
            >
              {t('dmn.replace.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={confirmDelete} onOpenChange={(next) => useDmnStore.getState().setConfirmDelete(next)}>
        <DialogContent className="sm:max-w-md" data-testid="dmn-delete-dialog">
          <DialogHeader>
            <DialogTitle className="text-red-600">{t('dmn.delete.title')}</DialogTitle>
            <DialogDescription>
              {t(decisionCount === 1 ? 'dmn.delete.body.one' : 'dmn.delete.body', { n: decisionCount })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-4 flex justify-end gap-2 sm:justify-end">
            <Button variant="outline" onClick={() => useDmnStore.getState().setConfirmDelete(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="destructive"
              className="bg-red-600 text-white hover:bg-red-700"
              data-testid="dmn-delete-confirm"
              onClick={() => void deleteAll()}
            >
              {t('dmn.delete.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {open && (
        <Suspense
          fallback={
            <div className="dm-root" aria-busy="true">
              <div className="fl-card dm-card">
                <div className="dm-loading">{t('dmn.ws.loading')}</div>
              </div>
            </div>
          }
        >
          <DmnWorkspace />
        </Suspense>
      )}
    </>
  );
}
