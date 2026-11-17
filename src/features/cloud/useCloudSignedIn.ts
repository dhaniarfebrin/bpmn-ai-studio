import { useSyncExternalStore } from 'react';
import { getCloud } from './cloudRuntime';

/** True while a user is signed in to the cloud, so their diagrams are synced and not only in this browser. */
export function useCloudSignedIn(): boolean {
  const cloud = getCloud();
  return useSyncExternalStore(
    (listener) => cloud?.engine.subscribe(listener) ?? (() => {}),
    () => cloud?.engine.getStatus().user != null,
  );
}
