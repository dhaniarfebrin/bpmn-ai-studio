import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { t } from '@/i18n';
import { listDiagrams, resetPageState } from '@/lib/workspace';
import { DiagramsModal } from './DiagramsModal';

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
});
