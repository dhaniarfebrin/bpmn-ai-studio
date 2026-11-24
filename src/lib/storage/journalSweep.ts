import { recordDiagnostic } from '../diagnostics';
import type { IdbStore } from './idbStore';
import { clearJournal, journalTime, listJournalKeys, readJournal, tabIdOfJournalKey } from './journal';
import { tabLockName, type TabLocks } from './tabLocks';

/** Writes one journal into the store (durability strict), then removes it. Returns the keys written; [] when it was empty or the write failed (the journal then stays). Never rejects. */
export async function replayJournal(store: IdbStore, key: string): Promise<string[]> {
  const writes = readJournal(key);
  if (writes.length === 0) {
    clearJournal(key); // absent or unreadable: nothing to keep
    return [];
  }
  try {
    await store.writeBatch(
      writes.flatMap(([k, value]) => (value === null ? [] : [[k, value] as const])),
      writes.flatMap(([k, value]) => (value === null ? [k] : [])),
      { durability: 'strict' },
    );
  } catch (error) {
    recordDiagnostic('warn', 'Journal replay failed', String(error));
    return [];
  }
  clearJournal(key);
  return writes.map(([k]) => k);
}

/** Boot: replays every journal except `ownKey` whose tab is gone, oldest first. `locks` null: every other journal counts as orphaned. */
export async function replayOrphanJournals(store: IdbStore, ownKey: string, locks: TabLocks | null): Promise<string[]> {
  const keys = listJournalKeys()
    .filter((key) => key !== ownKey)
    .sort((a, b) => journalTime(a).localeCompare(journalTime(b)));
  const replayed: string[] = [];
  for (const key of keys) {
    const tabId = tabIdOfJournalKey(key);
    if (locks === null || tabId === null) replayed.push(...(await replayJournal(store, key))); // legacy key has no owner lock
    else
      await locks.tryRun(tabLockName(tabId), async () => {
        replayed.push(...(await replayJournal(store, key)));
      });
  }
  return replayed;
}

export interface JournalWatchOptions {
  store: IdbStore;
  ownKey: string;
  locks: TabLocks;
  /** Keys this tab just wrote into the store from a dead tab's journal. */
  onReplayed: (keys: string[]) => void;
}

/** While this tab lives: when another tab writes its journal, queue for that tab's lock; the lock is granted when it dies. */
export function watchJournals(options: JournalWatchOptions): () => void {
  const { store, ownKey, locks, onReplayed } = options;
  const watching = new Set<string>();
  let stopped = false;
  const onStorage = (event: StorageEvent): void => {
    const key = event.key;
    if (key === null || event.newValue === null || key === ownKey || watching.has(key)) return;
    const tabId = tabIdOfJournalKey(key);
    if (tabId === null) return;
    watching.add(key);
    void locks.run(tabLockName(tabId), async () => {
      watching.delete(key);
      if (stopped) return;
      const keys = await replayJournal(store, key);
      if (keys.length > 0) onReplayed(keys);
    });
  };
  window.addEventListener('storage', onStorage);
  return () => {
    stopped = true;
    window.removeEventListener('storage', onStorage);
  };
}
