import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setCurrentLocale } from '@/i18n';
import type { SyncStatus } from '@/lib/cloud/syncEngine';
import * as route from '@/lib/route';
import * as workspace from '@/lib/workspace';
import { SyncNotices } from './SyncNotices';

const fakes = vi.hoisted(() => ({ runtime: null as unknown }));
vi.mock('./cloudRuntime', () => ({ getCloud: () => fakes.runtime }));

const BASE: SyncStatus = {
  phase: 'idle',
  error: null,
  conflicts: [],
  lastSyncedAt: null,
  user: { uid: 'u1', email: 'ana@example.com' },
  pending: false,
  offline: false,
  remoteUpdate: false,
  copied: null,
};

function fakeRuntime(initial: SyncStatus) {
  let status = initial;
  const listeners = new Set<() => void>();
  const engine = {
    reloadNow: vi.fn(),
    dismissCopied: vi.fn(),
    getStatus: () => status,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  fakes.runtime = { engine };
  return {
    engine,
    set(next: Partial<SyncStatus>) {
      status = { ...status, ...next };
      act(() => listeners.forEach((l) => l()));
    },
  };
}

beforeEach(() => {
  fakes.runtime = null;
  setCurrentLocale('en');
  vi.spyOn(route, 'openDiagram').mockImplementation(() => {});
  vi.spyOn(workspace, 'setActiveDiagramId').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('SyncNotices', () => {
  it('renders nothing without cloud, when signed out, or with nothing to say', () => {
    const { container } = render(<SyncNotices />);
    expect(container.innerHTML).toBe('');
    cleanup();
    fakeRuntime({ ...BASE, user: null, remoteUpdate: true });
    expect(render(<SyncNotices />).container.innerHTML).toBe('');
    cleanup();
    fakeRuntime(BASE);
    expect(render(<SyncNotices />).container.innerHTML).toBe('');
  });

  it('a remote update waiting for a reload shows a banner whose button reloads', () => {
    const f = fakeRuntime(BASE);
    render(<SyncNotices />);
    expect(screen.queryByTestId('cloud-remote-update')).toBeNull();
    f.set({ remoteUpdate: true });
    expect(screen.getByTestId('cloud-remote-update').textContent).toContain('Updated on another device.');
    fireEvent.click(screen.getByTestId('cloud-reload'));
    expect(f.engine.reloadNow).toHaveBeenCalledTimes(1);
  });

  it('closing the remote-update banner hides it until the next remote change', () => {
    const f = fakeRuntime({ ...BASE, remoteUpdate: true });
    render(<SyncNotices />);
    fireEvent.click(screen.getByLabelText('Dismiss'));
    expect(screen.queryByTestId('cloud-remote-update')).toBeNull();
    expect(f.engine.reloadNow).not.toHaveBeenCalled();
    f.set({ remoteUpdate: false });
    f.set({ remoteUpdate: true });
    expect(screen.getByTestId('cloud-remote-update')).toBeTruthy();
  });

  it('a conflict kept as a copy names the copy; Open switches to it and Dismiss clears the notice', () => {
    const f = fakeRuntime({ ...BASE, copied: { localId: 'copy-1', name: 'Leave request (my copy)' } });
    render(<SyncNotices />);
    expect(screen.getByTestId('cloud-copy-notice').textContent).toContain('Leave request (my copy)');
    fireEvent.click(screen.getByTestId('cloud-copy-open'));
    expect(f.engine.dismissCopied).toHaveBeenCalledTimes(1);
    expect(workspace.setActiveDiagramId).toHaveBeenCalledWith('copy-1');
    expect(route.openDiagram).toHaveBeenCalledWith('copy-1');
    fireEvent.click(screen.getByLabelText('Dismiss'));
    expect(f.engine.dismissCopied).toHaveBeenCalledTimes(2);
  });

  it('uses the Indonesian strings after a locale change', () => {
    setCurrentLocale('id');
    fakeRuntime({ ...BASE, remoteUpdate: true });
    render(<SyncNotices />);
    expect(screen.getByTestId('cloud-remote-update').textContent).toContain('Diperbarui di perangkat lain.');
    expect(screen.getByTestId('cloud-reload').textContent).toBe('Muat ulang');
  });
});
