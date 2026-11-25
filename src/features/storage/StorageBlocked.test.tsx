import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setCurrentLocale, t } from '@/i18n';
import source from './StorageBlocked.tsx?raw';
import { mountStorageBlocked } from './StorageBlocked';

beforeEach(() => setCurrentLocale('en'));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('StorageBlocked', () => {
  it('SB1 renders both reasons and Reload calls location.reload', () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    act(() => mountStorageBlocked(root, 'open-failed'));
    expect(screen.getByTestId('storage-blocked').getAttribute('role')).toBe('alert');
    expect(screen.getByText(t('storage.blocked.openFailed'))).toBeTruthy();
    act(() => mountStorageBlocked(root, 'newer-version'));
    expect(screen.getByText(t('storage.blocked.newerVersion'))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t('storage.blocked.reload') }));
    expect(reload).toHaveBeenCalledTimes(1);
    act(() => root.unmount());
    host.remove();
  });

  it('SB2 imports no app store', () => {
    expect(source).not.toMatch(/@\/store|\.\.\/store|\/store['"]/);
  });
});
