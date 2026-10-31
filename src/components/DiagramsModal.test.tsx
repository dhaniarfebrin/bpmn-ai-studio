import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { t } from '@/i18n';
import { BACKUP_REMINDER_KEY } from '@/lib/backupReminder';
import { downloadBlob } from '@/lib/download';
import { listDiagrams, resetPageState } from '@/lib/workspace';
import { DiagramsModal } from './DiagramsModal';

vi.mock('@/lib/download', () => ({ downloadBlob: vi.fn() }));

beforeEach(() => {
  localStorage.clear();
  resetPageState();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('DiagramsModal', () => {
  it('shows the storage-full message and keeps the list when creating fails', () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    render(<DiagramsModal open onOpenChange={() => {}} />);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });

    fireEvent.change(screen.getByLabelText(t('workspace.newNamePlaceholder')), { target: { value: 'Second' } });
    fireEvent.click(screen.getByRole('button', { name: t('workspace.newDiagram') }));

    expect(screen.getByRole('status').textContent).toBe(t('errors.storageFull'));
    expect(reload).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    expect(listDiagrams()).toHaveLength(1);
    vi.unstubAllGlobals();
  });

  it('remembers the time of a downloaded backup', () => {
    render(<DiagramsModal open onOpenChange={() => {}} />);
    expect(localStorage.getItem(BACKUP_REMINDER_KEY)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: t('workspace.downloadBackup') }));

    expect(downloadBlob).toHaveBeenCalledTimes(1);
    const stored = JSON.parse(localStorage.getItem(BACKUP_REMINDER_KEY) ?? '{}');
    expect(Math.abs(stored.lastBackupAt - Date.now())).toBeLessThan(5_000);
  });

  it('offers a reset only when the caller can start one, and closes before asking', () => {
    const { rerender } = render(<DiagramsModal open onOpenChange={() => {}} />);
    expect(screen.queryByRole('button', { name: t('canvas.reset') })).toBeNull();

    const onReset = vi.fn();
    const onOpenChange = vi.fn();
    rerender(<DiagramsModal open onOpenChange={onOpenChange} onReset={onReset} />);
    fireEvent.click(screen.getByRole('button', { name: t('canvas.reset') }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onReset).toHaveBeenCalledTimes(1);
  });
});
