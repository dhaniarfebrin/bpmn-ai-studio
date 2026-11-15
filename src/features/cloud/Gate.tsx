import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { hasDiagram, setActiveDiagramId } from '@/lib/workspace';
import { HOME_PATH, parseRoute } from '@/lib/route';
import { useT } from '@/i18n';
import type { CloudRuntime } from './cloudRuntime';
import { Landing } from './Landing';

const Home = lazy(() => import('@/features/home/Home').then((m) => ({ default: m.Home })));

/**
 * Chooses the screen when the cloud is on: signed out sees the landing, signed in sees Home or the workspace
 * (`/d/<id>`, passed as children). Screens change by full page load (see route.ts), so a path decides what the
 * page is for its whole life.
 */
export function Gate({ cloud, children }: { cloud: CloudRuntime; children: ReactNode }) {
  const t = useT();
  // undefined until the first sign-in callback, so a signed-in user never sees the landing flash.
  const [signedIn, setSignedIn] = useState<boolean | undefined>(undefined);
  useEffect(() => cloud.auth.onChange((user) => setSignedIn(user !== null)), [cloud]);

  const route = parseRoute(window.location.pathname);
  const diagramId = route.kind === 'diagram' && hasDiagram(route.id) ? route.id : null;
  let redirectTo: string | null = null;
  if (signedIn === false && route.kind !== 'landing') redirectTo = '/';
  else if (signedIn && route.kind !== 'home' && diagramId === null) redirectTo = HOME_PATH;

  useEffect(() => {
    if (redirectTo !== null) window.location.replace(redirectTo);
  }, [redirectTo]);
  useEffect(() => {
    if (signedIn && diagramId) setActiveDiagramId(diagramId);
  }, [signedIn, diagramId]);

  if (signedIn === undefined || redirectTo !== null) {
    return <div className="flex min-h-screen items-center justify-center bg-canvas text-slate-500">{t('gate.loading')}</div>;
  }
  if (!signedIn) return <Landing auth={cloud.auth} />;
  if (diagramId) return <>{children}</>;
  return (
    <Suspense fallback={null}>
      <Home />
    </Suspense>
  );
}
