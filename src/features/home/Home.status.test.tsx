import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setCurrentLocale } from '@/i18n';
import type { SyncStatus } from '@/lib/cloud/syncEngine';
import { Home } from './Home';

const fakes = vi.hoisted(() => ({ runtime: null as unknown }));
vi.mock('@/features/cloud/cloudRuntime', () => ({ getCloud: () => fakes.runtime }));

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

function fakeRuntime() {
  let status = BASE;
  const listeners = new Set<() => void>();
  fakes.runtime = {
    engine: {
      start: vi.fn(() => () => {}),
      getStatus: () => status,
      subscribe: (l: () => void) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    },
    auth: { signOut: vi.fn(async () => {}) },
  };
  return (next: Partial<SyncStatus>) => {
    status = { ...status, ...next };
    act(() => listeners.forEach((l) => l()));
  };
}

beforeEach(() => {
  localStorage.clear();
  setCurrentLocale('en');
});
afterEach(cleanup);

describe('Home sync status line', () => {
  it('shows the account, then Saving while a push is pending, then Offline', () => {
    const set = fakeRuntime();
    render(<Home />);
    const line = () => screen.getByText(/ana@example.com/).textContent ?? '';
    expect(line()).not.toContain('Saving');
    expect(line()).not.toContain('Offline');
    set({ pending: true });
    expect(line()).toContain('Saving...');
    set({ pending: true, offline: true, phase: 'error', error: 'network' });
    expect(line()).toContain('Offline');
    expect(line()).not.toContain('Saving');
    set({ pending: false, offline: false, phase: 'idle', error: null });
    expect(line()).not.toContain('Offline');
  });
});
