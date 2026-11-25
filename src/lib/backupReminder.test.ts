import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BACKUP_REMINDER_KEY,
  checkBackupReminder,
  dismissBackupReminder,
  isBackupReminderDue,
  recordBackupDone,
} from './backupReminder';
import { setStoragePort } from './storagePort';
import { memoryStoragePort } from './testing/memoryStoragePort';
import { resetPageState } from './workspace';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 9, 29);

describe('isBackupReminderDue', () => {
  const base = { now: NOW, hasDiagram: true };

  it('is never due without a stored diagram', () => {
    expect(isBackupReminderDue({ ...base, hasDiagram: false, firstSeenAt: NOW - 30 * DAY })).toBe(false);
  });

  it('with no backup ever, is due once the first diagram is 3 days old', () => {
    expect(isBackupReminderDue({ ...base, firstSeenAt: NOW - 3 * DAY + 1 })).toBe(false);
    expect(isBackupReminderDue({ ...base, firstSeenAt: NOW - 3 * DAY })).toBe(true);
  });

  it('with no backup and no first-seen time, is not due', () => {
    expect(isBackupReminderDue(base)).toBe(false);
  });

  it('after a backup, is due once the backup is 7 days old', () => {
    const firstSeenAt = NOW - 60 * DAY;
    expect(isBackupReminderDue({ ...base, firstSeenAt, lastBackupAt: NOW - 7 * DAY + 1 })).toBe(false);
    expect(isBackupReminderDue({ ...base, firstSeenAt, lastBackupAt: NOW - 7 * DAY })).toBe(true);
  });

  it('a dismissal hides it for 7 days', () => {
    const due = { ...base, firstSeenAt: NOW - 10 * DAY };
    expect(isBackupReminderDue({ ...due, dismissedAt: NOW - 7 * DAY + 1 })).toBe(false);
    expect(isBackupReminderDue({ ...due, dismissedAt: NOW - 7 * DAY })).toBe(true);
  });
});

describe('stored reminder state', () => {
  beforeEach(() => {
    localStorage.clear();
    resetPageState();
  });

  it('is not due with no stored diagram, and stamps nothing', () => {
    expect(checkBackupReminder(NOW + 30 * DAY)).toBe(false);
    expect(localStorage.getItem(BACKUP_REMINDER_KEY)).toBeNull();
  });

  it('stamps first-seen once a diagram is stored, then comes due after 3 days', () => {
    localStorage.setItem('bpmn-studio.richGraph.v1', '{}');
    expect(checkBackupReminder(NOW)).toBe(false);
    expect(checkBackupReminder(NOW + 2 * DAY)).toBe(false);
    expect(checkBackupReminder(NOW + 3 * DAY)).toBe(true);
  });

  it('a recorded backup hides it until 7 days later', () => {
    localStorage.setItem('bpmn-studio.richGraph.v1', '{}');
    checkBackupReminder(NOW);
    recordBackupDone(NOW + 5 * DAY);
    expect(checkBackupReminder(NOW + 6 * DAY)).toBe(false);
    expect(checkBackupReminder(NOW + 12 * DAY)).toBe(true);
  });

  it('a dismissal hides it for 7 days', () => {
    localStorage.setItem('bpmn-studio.richGraph.v1', '{}');
    checkBackupReminder(NOW);
    expect(checkBackupReminder(NOW + 4 * DAY)).toBe(true);
    dismissBackupReminder(NOW + 4 * DAY);
    expect(checkBackupReminder(NOW + 10 * DAY)).toBe(false);
    expect(checkBackupReminder(NOW + 11 * DAY)).toBe(true);
  });

  it('ignores corrupt stored state', () => {
    localStorage.setItem('bpmn-studio.richGraph.v1', '{}');
    localStorage.setItem(BACKUP_REMINDER_KEY, '{nope');
    expect(checkBackupReminder(NOW)).toBe(false);
  });
});

describe('through the storage port', () => {
  afterEach(() => setStoragePort(null));

  it('sees a diagram key that only the installed port holds', () => {
    resetPageState();
    const port = memoryStoragePort();
    setStoragePort(port);
    port.set('bpmn-studio.richGraph.v1', '{}');
    checkBackupReminder(NOW);
    expect(checkBackupReminder(NOW + 3 * DAY)).toBe(true);
  });
});

describe('downloadWorkspaceBackup', () => {
  it('downloads the dated workspace JSON and records the backup', async () => {
    vi.resetModules();
    const downloadBlob = vi.fn();
    vi.doMock('./download', () => ({ downloadBlob }));
    const mod = await import('./backupReminder');
    mod.downloadWorkspaceBackup(new Date(Date.UTC(2026, 9, 29, 12)));
    expect(downloadBlob).toHaveBeenCalledTimes(1);
    expect(downloadBlob.mock.calls[0][1]).toBe('bpmn-ai-studio-backup-2026-10-29.json');
    expect(JSON.parse(localStorage.getItem(mod.BACKUP_REMINDER_KEY) ?? '{}').lastBackupAt).toBeTypeOf('number');
    vi.doUnmock('./download');
  });
});
