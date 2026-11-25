import { downloadBlob } from './download';
import { getStoragePort } from './storagePort';
import { SCOPED_BASE_KEYS, exportWorkspace, listDiagrams, scopedKey } from './workspace';

export const BACKUP_REMINDER_KEY = 'bpmn-studio.backupReminder.v1';

const DAY = 86_400_000;
const FIRST_BACKUP_AFTER = 3 * DAY;
const REPEAT_BACKUP_AFTER = 7 * DAY;
const DISMISS_FOR = 7 * DAY;

// All times are epoch milliseconds.
interface ReminderState {
  /** When a stored diagram was first seen; a diagram has no creation date of its own. */
  firstSeenAt?: number;
  lastBackupAt?: number;
  dismissedAt?: number;
}

export function isBackupReminderDue(input: ReminderState & { now: number; hasDiagram: boolean }): boolean {
  const { now, hasDiagram, firstSeenAt, lastBackupAt, dismissedAt } = input;
  if (!hasDiagram) return false;
  if (dismissedAt !== undefined && now - dismissedAt < DISMISS_FOR) return false;
  if (lastBackupAt !== undefined) return now - lastBackupAt >= REPEAT_BACKUP_AFTER;
  return firstSeenAt !== undefined && now - firstSeenAt >= FIRST_BACKUP_AFTER;
}

function load(): ReminderState {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(BACKUP_REMINDER_KEY) ?? '{}');
    const raw = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as Record<string, unknown>;
    const time = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
    return { firstSeenAt: time(raw.firstSeenAt), lastBackupAt: time(raw.lastBackupAt), dismissedAt: time(raw.dismissedAt) };
  } catch {
    return {};
  }
}

function save(state: ReminderState): void {
  try {
    localStorage.setItem(BACKUP_REMINDER_KEY, JSON.stringify(state));
  } catch {
    // Without storage the reminder just cannot remember; it never blocks the app.
  }
}

function hasStoredDiagram(): boolean {
  try {
    const port = getStoragePort();
    return port !== null && listDiagrams().some((d) => SCOPED_BASE_KEYS.some((base) => port.get(scopedKey(base, d.id)) !== null));
  } catch {
    return false;
  }
}

export function recordBackupDone(now = Date.now()): void {
  save({ ...load(), lastBackupAt: now });
}

/** Saves the whole workspace as a dated JSON file and records the backup. Throws when the export fails. */
export function downloadWorkspaceBackup(now = new Date()): void {
  downloadBlob(
    new Blob([exportWorkspace()], { type: 'application/json' }),
    `bpmn-ai-studio-backup-${now.toISOString().slice(0, 10)}.json`
  );
  recordBackupDone();
}

export function dismissBackupReminder(now = Date.now()): void {
  save({ ...load(), dismissedAt: now });
}

/** True when the reminder should show now. Stamps the first time a stored diagram is seen. */
export function checkBackupReminder(now = Date.now()): boolean {
  const hasDiagram = hasStoredDiagram();
  const state = load();
  if (hasDiagram && state.firstSeenAt === undefined) {
    state.firstSeenAt = now;
    save(state);
  }
  return isBackupReminderDue({ ...state, now, hasDiagram });
}
