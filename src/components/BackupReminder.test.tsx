import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { t } from '@/i18n';
import { BACKUP_REMINDER_KEY } from '@/lib/backupReminder';
import { resetPageState } from '@/lib/workspace';
import { BackupReminder } from './BackupReminder';

const DAY = 86_400_000;

function seed(state: object) {
  localStorage.setItem('bpmn-studio.richGraph.v1', '{}');
  localStorage.setItem(BACKUP_REMINDER_KEY, JSON.stringify(state));
}

beforeEach(() => {
  localStorage.clear();
  resetPageState();
});
afterEach(cleanup);

describe('BackupReminder', () => {
  it('stays hidden when no backup is due', () => {
    seed({ firstSeenAt: Date.now() - DAY });
    render(<BackupReminder onOpenDiagrams={() => {}} />);
    expect(screen.queryByText(t('backup.reminder'))).toBeNull();
  });

  it('shows when due and opens the diagrams dialog from its button', () => {
    seed({ firstSeenAt: Date.now() - 4 * DAY });
    const open = vi.fn();
    render(<BackupReminder onOpenDiagrams={open} />);
    expect(screen.getByText(t('backup.reminder'))).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: t('backup.open') }));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('hides on dismiss and stays hidden on the next load', () => {
    seed({ firstSeenAt: Date.now() - 4 * DAY });
    render(<BackupReminder onOpenDiagrams={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: t('common.dismiss') }));
    expect(screen.queryByText(t('backup.reminder'))).toBeNull();

    cleanup();
    render(<BackupReminder onOpenDiagrams={() => {}} />);
    expect(screen.queryByText(t('backup.reminder'))).toBeNull();
  });
});
