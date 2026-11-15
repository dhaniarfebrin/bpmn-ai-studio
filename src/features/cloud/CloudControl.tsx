import { useEffect, useState, useSyncExternalStore } from 'react';
import { AlertTriangle, Cloud, CloudOff, LogOut, RefreshCw } from 'lucide-react';
import { useT } from '@/i18n';
import { getCloud } from './cloudRuntime';
import { ConflictDialog } from './ConflictDialog';
import { ShareDialog } from './ShareDialog';
import { SyncNotices } from './SyncNotices';
import { readDiagramSync } from '@/lib/cloud/syncState';
import { getActiveDiagramName, getPageDiagramId } from '@/lib/workspace';

const ICON = 'h-4 w-4 shrink-0';

/** Sign-in button and sync status for the top bar. Rendered only when the cloud feature is on. */
export function CloudControl() {
  const t = useT();
  const cloud = getCloud();
  const [signInFailed, setSignInFailed] = useState(false);
  const [hiddenKey, setHiddenKey] = useState<string | null>(null);
  const status = useSyncExternalStore(
    (listener) => cloud?.engine.subscribe(listener) ?? (() => {}),
    () => cloud?.engine.getStatus() ?? null,
  );

  useEffect(() => cloud?.engine.start(), [cloud]);

  if (!cloud || !status) return null;
  const conflict = status.conflicts[0] ?? null;
  const conflictKey = conflict ? `${conflict.localId}:${conflict.server.rev}` : null;

  const signIn = () => {
    setSignInFailed(false);
    cloud.auth.signIn().catch(() => setSignInFailed(true));
  };

  if (!status.user) {
    return (
      <button
        type="button"
        onClick={signIn}
        className="fl-btn"
        title={signInFailed ? t('cloud.signInFailed') : t('cloud.signIn')}
        aria-label={t('cloud.signIn')}
        data-testid="cloud-sign-in"
      >
        {signInFailed ? <AlertTriangle className={ICON} /> : <CloudOff className={ICON} />}
        <span className="hidden lg:inline">{t('cloud.signIn')}</span>
      </button>
    );
  }

  let label = t('cloud.status.synced');
  let title = t('cloud.account', { email: status.user.email ?? t('cloud.accountUnknown') });
  let Icon = Cloud;
  if (conflict) {
    label = t('cloud.status.conflict');
    title = t('cloud.status.conflict.title');
    Icon = AlertTriangle;
  } else if (status.offline) {
    label = t('cloud.status.offline');
    title = t('cloud.status.offline.title');
    Icon = CloudOff;
  } else if (status.error) {
    label = t('cloud.status.error');
    title = t(`cloud.status.error.${status.error}`);
    Icon = AlertTriangle;
  } else if (status.phase === 'syncing') {
    label = t('cloud.status.syncing');
    Icon = RefreshCw;
  } else if (status.pending) {
    label = t('cloud.status.saving');
    Icon = RefreshCw;
  }

  // Sharing needs the diagram on the server: a rev above 0 means an upload went through.
  const sync = readDiagramSync(getPageDiagramId());
  const cloudId = sync && sync.rev > 0 ? sync.cloudId : null;

  return (
    <>
      {cloudId && <ShareDialog api={cloud.api} cloudId={cloudId} name={getActiveDiagramName()} />}
      <button
        type="button"
        onClick={() => (conflict ? setHiddenKey(null) : void cloud.engine.sync())}
        className="fl-btn"
        title={title}
        aria-label={`${label}. ${title}`}
        data-testid="cloud-status"
      >
        <Icon className={`${ICON} ${status.phase === 'syncing' ? 'animate-spin' : ''}`} />
        <span className="hidden lg:inline">{label}</span>
      </button>
      <button
        type="button"
        onClick={() => void cloud.auth.signOut()}
        className="fl-btn icon"
        title={t('cloud.signOut')}
        aria-label={t('cloud.signOut')}
        data-testid="cloud-sign-out"
      >
        <LogOut className={ICON} />
      </button>
      <SyncNotices />
      <ConflictDialog
        conflict={conflictKey !== null && conflictKey !== hiddenKey ? conflict : null}
        onResolve={(id, choice) => cloud.engine.resolveConflict(id, choice)}
        onLater={() => setHiddenKey(conflictKey)}
      />
    </>
  );
}
