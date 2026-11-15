import { useEffect, useState, useSyncExternalStore } from 'react';
import { LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getCloud } from '@/features/cloud/cloudRuntime';
import { SyncNotices } from '@/features/cloud/SyncNotices';
import { useDiagramActions } from './useDiagramActions';
import { createDiagram, setActiveDiagramId } from '@/lib/workspace';
import { openDiagram } from '@/lib/route';
import { useT } from '@/i18n';
import { APP_INFO } from '@/lib/appInfo';
import { AboutLink } from '@/features/about/AboutLink';

/** The signed-in start page: the user's diagrams as cards. Opening one loads the workspace on `/d/<id>`. */
export function Home() {
  const t = useT();
  const cloud = getCloud();
  const [newName, setNewName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const { diagrams, renamingId, renameValue, setRenameValue, confirmDeleteId, startRename, submitRename, requestDelete } =
    useDiagramActions();
  // The sync engine runs here too, so the diagrams of other devices show up; its status re-renders the list.
  const status = useSyncExternalStore(
    (listener) => cloud?.engine.subscribe(listener) ?? (() => {}),
    () => cloud?.engine.getStatus() ?? null,
  );
  useEffect(() => cloud?.engine.start(), [cloud]);

  const open = (id: string) => {
    setActiveDiagramId(id);
    openDiagram(id);
  };

  const create = () => {
    try {
      open(createDiagram(newName).id);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.storageFull'));
    }
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 p-6" data-testid="home">
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold text-slate-900">{t('home.title')}</h1>
          {status?.user && (
            <p className="truncate text-xs text-slate-500">
              {t('cloud.account', { email: status.user.email ?? t('cloud.accountUnknown') })}
              {status.offline ? ` - ${t('cloud.status.offline')}` : status.phase === 'syncing' || status.pending ? ` - ${t('cloud.status.saving')}` : ''}
            </p>
          )}
        </div>
        <Button variant="outline" size="sm" onClick={() => void cloud?.auth.signOut()} data-testid="home-sign-out">
          <LogOut className="mr-2 h-4 w-4" aria-hidden />
          {t('cloud.signOut')}
        </Button>
      </header>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          create();
        }}
      >
        <Input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder={t('workspace.newNamePlaceholder')}
          aria-label={t('workspace.newNamePlaceholder')}
        />
        <Button type="submit" data-testid="home-new">
          {t('workspace.newDiagram')}
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}

      <ul className="grid gap-3 sm:grid-cols-2">
        {diagrams.map((d) => (
          <li key={d.id} className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4" data-testid="diagram-card">
            {renamingId === d.id ? (
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  submitRename(d.id);
                }}
              >
                <Input autoFocus value={renameValue} onChange={(e) => setRenameValue(e.target.value)} aria-label={t('workspace.nameLabel')} />
                <Button type="submit" size="sm" disabled={!renameValue.trim()}>
                  {t('common.save')}
                </Button>
              </form>
            ) : (
              <>
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-slate-900">{d.name}</div>
                  <div className="text-xs text-slate-500">{t('workspace.updated', { date: new Date(d.updatedAt).toLocaleString() })}</div>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" aria-label={t('workspace.openNamed', { name: d.name })} onClick={() => open(d.id)}>
                    {t('common.open')}
                  </Button>
                  <Button variant="outline" size="sm" aria-label={t('workspace.renameNamed', { name: d.name })} onClick={() => startRename(d)}>
                    {t('common.rename')}
                  </Button>
                  {diagrams.length > 1 && (
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={t(confirmDeleteId === d.id ? 'workspace.confirmDeleteNamed' : 'workspace.deleteNamed', { name: d.name })}
                      className={confirmDeleteId === d.id ? 'text-red-600 border-red-300' : undefined}
                      onClick={() => requestDelete(d.id)}
                    >
                      {confirmDeleteId === d.id ? t('workspace.confirmDelete') : t('common.delete')}
                    </Button>
                  )}
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
      <SyncNotices />
      <footer className="text-xs text-slate-500">
        {t('about.madeBy', { author: APP_INFO.author })} · <AboutLink />
      </footer>
    </main>
  );
}
