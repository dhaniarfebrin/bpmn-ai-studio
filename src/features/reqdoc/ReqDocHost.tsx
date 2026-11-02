import { lazy, Suspense, useEffect } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/i18n';
import { useReqdocStore } from './reqdocStore';

// The workspace, the document builder, and the Markdown and Word renderers load when it is first opened.
const ReqDocWorkspace = lazy(() => import('./ReqDocWorkspace'));

/** Shows the requirements-document workspace when the Export menu opens it, mounted once inside the canvas. */
export function ReqDocHost() {
  const t = useT();
  const open = useReqdocStore((s) => s.open);
  const hasDiagram = useAppStore((s) => s.richGraph !== null);

  // A reset or an empty diagram leaves nothing to write about.
  useEffect(() => {
    if (!hasDiagram) useReqdocStore.getState().closeWorkspace();
  }, [hasDiagram]);

  if (!open) return null;
  return (
    <Suspense
      fallback={
        <div
          className="absolute inset-0 z-[12] flex items-center justify-center text-[13.5px] text-[var(--text-3)]"
          role="status"
          aria-busy="true"
        >
          {t('reqdoc.loading')}
        </div>
      }
    >
      <ReqDocWorkspace />
    </Suspense>
  );
}
