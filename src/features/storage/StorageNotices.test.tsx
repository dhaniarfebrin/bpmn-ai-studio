import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setCurrentLocale } from '@/i18n';
import * as backup from '@/lib/backupReminder';
import { resetMigrationReport, updateMigrationReport } from '@/lib/storage/migrationReport';
import { resetStorageHealth, setStorageHealth, type StorageHealthReason } from '@/lib/storage/storageHealth';
import { StorageNotices } from './StorageNotices';

function fail(reason: StorageHealthReason) {
  act(() => setStorageHealth({ state: 'failed', reason, failures: 3 }));
}

beforeEach(() => {
  setCurrentLocale('en');
  vi.spyOn(backup, 'downloadWorkspaceBackup').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  resetStorageHealth();
  resetMigrationReport();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('StorageNotices', () => {
  it('SN1: renders nothing while storage is ok', () => {
    expect(render(<StorageNotices />).container.innerHTML).toBe('');
  });

  it('SN2: renders nothing while degraded', () => {
    render(<StorageNotices />);
    act(() => setStorageHealth({ state: 'degraded', reason: 'flush-error', failures: 1 }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('SN3: a failed flush shows an alert with title, body and a backup button', () => {
    render(<StorageNotices />);
    fail('flush-error');
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Changes are not being saved on this device');
    expect(alert.textContent).toContain('The app keeps trying.');
    expect(screen.getByTestId('storage-backup').textContent).toBe('Download backup');
  });

  it('SN4: the backup button downloads the workspace', () => {
    render(<StorageNotices />);
    fail('quota');
    fireEvent.click(screen.getByTestId('storage-backup'));
    expect(backup.downloadWorkspaceBackup).toHaveBeenCalledTimes(1);
  });

  it('SN5: a closed store offers Reload, which reloads the page', () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    render(<StorageNotices />);
    fail('closed');
    expect(screen.queryByTestId('storage-backup')).toBeNull();
    fireEvent.click(screen.getByTestId('storage-reload'));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('SN6: dismiss hides the reason until it changes or storage recovers', () => {
    render(<StorageNotices />);
    fail('flush-error');
    fireEvent.click(screen.getByLabelText('Dismiss'));
    expect(screen.queryByRole('alert')).toBeNull();
    fail('flush-error');
    act(() => setStorageHealth({ state: 'failed', reason: 'flush-error', failures: 4 }));
    expect(screen.queryByRole('alert')).toBeNull();
    fail('quota');
    expect(screen.getByTestId('storage-notice-quota')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Dismiss'));
    act(() => resetStorageHealth());
    fail('quota');
    expect(screen.getByTestId('storage-notice-quota')).toBeTruthy();
  });

  it('SN7: shows the Indonesian title', () => {
    setCurrentLocale('id');
    render(<StorageNotices />);
    fail('flush-error');
    expect(screen.getByRole('alert').textContent).toContain('Perubahan tidak tersimpan di perangkat ini');
  });

  it('SN-new: a kept copy shows an info notice naming it, once dismissable', () => {
    updateMigrationReport({ reconciled: ['d1'], copies: [{ id: 'c1', name: 'One (copy from older version)' }] });
    render(<StorageNotices />);
    const notice = screen.getByTestId('storage-migrate-notice');
    expect(notice.getAttribute('role')).toBe('status');
    expect(notice.textContent).toContain('Kept both versions');
    expect(notice.textContent).toContain('One (copy from older version)');
    fireEvent.click(screen.getByLabelText('Dismiss'));
    expect(screen.queryByTestId('storage-migrate-notice')).toBeNull();
  });

  it('SN-new: a restore shows the restored notice; a plain copy shows nothing', () => {
    updateMigrationReport({ copied: 3 });
    expect(render(<StorageNotices />).container.innerHTML).toBe('');
    cleanup();
    updateMigrationReport({ restored: true });
    render(<StorageNotices />);
    expect(screen.getByTestId('storage-migrate-notice').textContent).toContain('Restored from an older copy');
  });
});
