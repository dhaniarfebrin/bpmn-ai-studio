// Uses localStorage directly on purpose: it is synchronous, so the journal is on disk when `pagehide` returns.
export const JOURNAL_KEY = 'bpmn-studio.journal.v1';
export const JOURNAL_TAB_PREFIX = 'bpmn-studio.journal.v1.';
export const JOURNAL_MAX_CHARS = 1_000_000; // proposal: keys + values, UTF-16 units

export const journalKeyOf = (tabId: string): string => JOURNAL_TAB_PREFIX + tabId;

/** The tab id part of a per-tab journal key; null for JOURNAL_KEY and any other key. */
export function tabIdOfJournalKey(key: string): string | null {
  return key.startsWith(JOURNAL_TAB_PREFIX) ? key.slice(JOURNAL_TAB_PREFIX.length) : null;
}

/** Every localStorage key that is a journal (the legacy one or a per-tab one); [] when localStorage throws. */
export function listJournalKeys(): string[] {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key !== null && (key === JOURNAL_KEY || key.startsWith(JOURNAL_TAB_PREFIX))) keys.push(key);
    }
    return keys;
  } catch {
    return [];
  }
}

/** The `at` of the stored record, or ''. Never throws. */
export function journalTime(key: string): string {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return '';
    const parsed: unknown = JSON.parse(raw);
    const at = typeof parsed === 'object' && parsed !== null ? (parsed as { at?: unknown }).at : undefined;
    return typeof at === 'string' ? at : '';
  } catch {
    return '';
  }
}

/** value null = the key was removed. */
export type JournalWrite = readonly [key: string, value: string | null];

/** Stores the writes. False (and the previous journal is left as it is) when they are too large or the store refuses. Never throws. */
export function writeJournal(writes: readonly JournalWrite[], key: string = JOURNAL_KEY): boolean {
  if (writes.length === 0) return true;
  let chars = 0;
  for (const [k, value] of writes) chars += k.length + (value?.length ?? 0);
  if (chars > JOURNAL_MAX_CHARS) return false;
  try {
    localStorage.setItem(key, JSON.stringify({ version: 1, at: new Date().toISOString(), writes }));
    return true;
  } catch {
    return false;
  }
}

function isWrite(item: unknown): item is JournalWrite {
  return (
    Array.isArray(item) &&
    item.length === 2 &&
    typeof item[0] === 'string' &&
    (item[1] === null || typeof item[1] === 'string')
  );
}

/** The stored writes; [] when absent, unreadable or of another version. Never throws, never removes. */
export function readJournal(key: string = JOURNAL_KEY): JournalWrite[] {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return [];
    const record = parsed as { version?: unknown; writes?: unknown };
    if (record.version !== 1 || !Array.isArray(record.writes) || !record.writes.every(isWrite)) return [];
    return record.writes.map(([key, value]): JournalWrite => [key, value]);
  } catch {
    return [];
  }
}

/** Never throws. */
export function clearJournal(key: string = JOURNAL_KEY): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // nothing to clear when the store is blocked
  }
}

/** localStorage-only marker that a verified copy to IndexedDB exists. It stays readable when IndexedDB fails. */
export const MIGRATED_HINT_KEY = 'bpmn-studio.idbMigrated.v1';

export function readMigratedHint(): boolean {
  try {
    return localStorage.getItem(MIGRATED_HINT_KEY) !== null;
  } catch {
    return false;
  }
}

/** Never throws. */
export function writeMigratedHint(at: string): void {
  try {
    localStorage.setItem(MIGRATED_HINT_KEY, at);
  } catch {
    // the hint is advisory; a blocked store just means no blocking screen later
  }
}

/** The page's localStorage for modules that may not name the global (eslint allowlist). Throws like the global when blocked. */
export function localStorageReader(): Storage {
  return localStorage;
}
