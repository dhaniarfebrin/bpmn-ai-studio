import type { TabLocks } from './tabLocks';

export const SYNC_LOCK_NAME = 'bpmn-studio-sync';
export const NAVIGATE_FLUSH_WAIT_MS = 1000; // proposal: equals FLUSH_MAX_WAIT_MS

export interface TabCoordination {
  locks: TabLocks;
  /** Re-reads every stored key under these prefixes, plus these exact keys, into this tab's cache (this tab's unflushed keys are kept) and announces the changed keys on the change bus. Never rejects. */
  refresh(prefixes: readonly string[], keys?: readonly string[]): Promise<void>;
  /** Commits this tab's pending writes; false when the commit failed (storage health shows it). */
  flush(): Promise<boolean>;
}

let current: TabCoordination | null = null;

export function setTabCoordination(next: TabCoordination | null): void {
  current = next;
}

/** The IndexedDB tab's lock and cache controls, or null (localStorage adapter, no Web Locks, tests). */
export function getTabCoordination(): TabCoordination | null {
  return current;
}

/** Runs `go` (a reload or navigation) after this tab's pending writes are committed, or after NAVIGATE_FLUSH_WAIT_MS. Without coordination it runs `go` synchronously, as before. */
export function afterFlush(go: () => void): void {
  const c = current;
  if (!c) return go();
  let done = false;
  const once = () => {
    if (!done) {
      done = true;
      go();
    }
  };
  setTimeout(once, NAVIGATE_FLUSH_WAIT_MS);
  void c.flush().then(once, once);
}
