import { lazy, Suspense, useEffect } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { cancelRender } from './queue';
import { exportGate } from '@/lib/exportGate';
import { useTaskRows } from '@/features/forms/taskRows';
import { useVideoStore } from './videoStore';

// The dialog, the scenario builder and (on the first render) the encoder load when the Export menu opens it.
const VideoDialog = lazy(() => import('./VideoDialog'));

/** Shows the video export dialog when the Export menu opens it, mounted once inside the canvas. */
export function VideoHost() {
  const open = useVideoStore((s) => s.open);
  const hasDiagram = useAppStore((s) => s.richGraph !== null);
  const { rows } = useTaskRows();
  const allowed = exportGate(
    {
      hasDiagram,
      hasDecisions: false,
      target: 'none',
      userTaskCount: rows.length,
      formCount: rows.filter((row) => row.status !== 'none').length,
    },
    'video'
  ).enabled;

  // A reset, an empty diagram or the last form gone leaves nothing to film; a running render stops with it.
  useEffect(() => {
    if (!allowed) {
      cancelRender();
      useVideoStore.getState().closeDialog();
    }
  }, [allowed]);

  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <VideoDialog />
    </Suspense>
  );
}
