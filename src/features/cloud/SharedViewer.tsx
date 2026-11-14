import { useEffect, useRef, useState } from 'react';
import { createApiClient } from '@/lib/cloud/apiClient';
import { getApiUrl } from '@/lib/cloud/config';
import { loadSharedView, type SharedView } from '@/lib/cloud/sharedView';
import { useT } from '@/i18n';

type State = { kind: 'loading' } | { kind: 'unavailable' } | SharedView;

/**
 * Read-only page of a share link: no sign-in, no editor, no chat, no sync engine, nothing written
 * to localStorage. Mounted instead of the app by main.tsx.
 */
export function SharedViewer({ token }: { token: string }) {
  const t = useT();
  const apiUrl = getApiUrl();
  const [state, setState] = useState<State>(apiUrl ? { kind: 'loading' } : { kind: 'unavailable' });
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    if (!apiUrl) return;
    void loadSharedView(createApiClient(apiUrl, async () => null), token).then((view) => {
      if (!cancelled) setState(view);
    });
    return () => {
      cancelled = true;
    };
  }, [token, apiUrl]);

  const ok = state.kind === 'ok' ? state : null;
  useEffect(() => {
    if (!ok || !container.current) return;
    let destroyed = false;
    let destroy = () => {};
    void import('bpmn-js/lib/NavigatedViewer').then(async ({ default: Viewer }) => {
      if (destroyed || !container.current) return;
      const viewer = new Viewer({ container: container.current });
      destroy = () => viewer.destroy();
      try {
        await viewer.importXML(ok.xml);
        (viewer.get('canvas') as { zoom(level: string): void }).zoom('fit-viewport');
      } catch {
        if (!destroyed) setState({ kind: 'invalid' });
      }
    });
    return () => {
      destroyed = true;
      destroy();
    };
  }, [ok]);

  useEffect(() => {
    document.title = ok ? `${ok.name} - BPMN AI Studio` : 'BPMN AI Studio';
  }, [ok]);

  const message =
    state.kind === 'notFound' ? 'shared.notFound'
    : state.kind === 'invalid' ? 'shared.invalid'
    : state.kind === 'rateLimited' ? 'shared.rateLimited'
    : state.kind === 'network' ? 'shared.network'
    : state.kind === 'unavailable' ? 'shared.unavailable'
    : null;

  return (
    <div className="flex h-screen flex-col bg-canvas text-slate-900" data-testid="shared-viewer">
      <header className="flex items-center justify-between gap-3 border-b border-hair px-4 py-2">
        <h1 className="truncate text-sm font-medium">{ok ? ok.name : t('shared.title')}</h1>
        <a href="/" className="shrink-0 text-sm underline" data-testid="shared-open-app">
          {t('shared.openApp')}
        </a>
      </header>
      {message ? (
        <div role="alert" className="m-auto max-w-md p-6 text-center" data-testid="shared-error">
          <p className="font-medium">{t(`${message}.title` as 'shared.notFound.title')}</p>
          <p className="mt-1 text-sm text-slate-500">{t(`${message}.body` as 'shared.notFound.body')}</p>
        </div>
      ) : state.kind === 'loading' ? (
        <p className="m-auto text-sm text-slate-500" role="status">
          {t('shared.loading')}
        </p>
      ) : (
        <div ref={container} className="min-h-0 flex-1 bg-white" data-testid="shared-canvas" aria-label={ok?.name} />
      )}
    </div>
  );
}
