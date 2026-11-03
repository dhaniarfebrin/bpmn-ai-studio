import { lazy, Suspense, useEffect } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { cancelRender } from './queue';
import { useVideoStore } from './videoStore';

// The dialog, the scenario builder and (on the first render) the encoder load when the Export menu opens it.
const VideoDialog = lazy(() => import('./VideoDialog'));

/** Shows the video export dialog when the Export menu opens it, mounted once inside the canvas. */
export function VideoHost() {
  const open = useVideoStore((s) => s.open);
  const hasDiagram = useAppStore((s) => s.richGraph !== null);

  // A reset or an empty diagram leaves nothing to film; a running render stops with it.
  useEffect(() => {
    if (!hasDiagram) {
      cancelRender();
      useVideoStore.getState().closeDialog();
    }
  }, [hasDiagram]);

  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <VideoDialog />
    </Suspense>
  );
}
