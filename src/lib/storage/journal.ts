// Uses localStorage directly on purpose: it is synchronous, so the journal is on disk when `pagehide` returns.
export const JOURNAL_KEY = 'bpmn-studio.journal.v1';
export const JOURNAL_MAX_CHARS = 1_000_000; // proposal: keys + values, UTF-16 units

/** value null = the key was removed. */
export type JournalWrite = readonly [key: string, value: string | null];

/** Stores the writes. False (and the previous journal is left as it is) when they are too large or the store refuses. Never throws. */
export function writeJournal(writes: readonly JournalWrite[]): boolean {
  if (writes.length === 0) return true;
  let chars = 0;
  for (const [key, value] of writes) chars += key.length + (value?.length ?? 0);
  if (chars > JOURNAL_MAX_CHARS) return false;
  try {
    localStorage.setItem(JOURNAL_KEY, JSON.stringify({ version: 1, at: new Date().toISOString(), writes }));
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
export function readJournal(): JournalWrite[] {
  try {
    const raw = localStorage.getItem(JOURNAL_KEY);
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
export function clearJournal(): void {
  try {
    localStorage.removeItem(JOURNAL_KEY);
  } catch {
    // nothing to clear when the store is blocked
  }
}
