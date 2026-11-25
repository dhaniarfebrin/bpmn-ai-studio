export const TAB_LOCK_PREFIX = 'bpmn-studio-tab-';
export const tabLockName = (tabId: string): string => TAB_LOCK_PREFIX + tabId;

export interface TabLocks {
  /** Waits for the exclusive lock `name`, runs `task`, releases when it settles. Rejects when `task` rejects. */
  run(name: string, task: () => Promise<void>): Promise<void>;
  /** Runs `task` only when the lock is free right now. Resolves false when it was held (task not run). */
  tryRun(name: string, task: () => Promise<void>): Promise<boolean>;
}

/** Web Locks of this browser, or null when it has none. */
export function browserTabLocks(): TabLocks | null {
  if (typeof navigator === 'undefined' || !navigator.locks) return null;
  const locks = navigator.locks;
  return {
    run: async (name, task) => {
      await locks.request(name, () => task());
    },
    tryRun: (name, task) =>
      locks.request(name, { ifAvailable: true }, async (lock) => {
        if (lock === null) return false;
        await task();
        return true;
      }),
  };
}

/** Holds the tab's own lock until the returned function is called. Resolves once the lock is granted. */
export function holdTabLock(locks: TabLocks, tabId: string): Promise<() => void> {
  return new Promise((granted) => {
    void locks.run(tabLockName(tabId), () => new Promise<void>((release) => granted(release)));
  });
}
