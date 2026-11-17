import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SyncStatus } from '@/lib/cloud/syncEngine';
import { useCloudSignedIn } from './useCloudSignedIn';

const fakes = vi.hoisted(() => ({ runtime: null as unknown }));
vi.mock('./cloudRuntime', () => ({ getCloud: () => fakes.runtime }));

function Probe() {
  return <p data-testid="probe">{String(useCloudSignedIn())}</p>;
}

function fakeRuntime(user: SyncStatus['user']) {
  let status = { user } as SyncStatus;
  const listeners = new Set<() => void>();
  fakes.runtime = {
    engine: {
      getStatus: () => status,
      subscribe: (l: () => void) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    },
  };
  return (next: SyncStatus['user']) => {
    status = { user: next } as SyncStatus;
    act(() => listeners.forEach((l) => l()));
  };
}

afterEach(() => {
  cleanup();
  fakes.runtime = null;
});

describe('useCloudSignedIn', () => {
  it('is false when the cloud feature is off', () => {
    render(<Probe />);
    expect(screen.getByTestId('probe').textContent).toBe('false');
  });

  it('follows sign-in and sign-out', () => {
    const set = fakeRuntime(null);
    render(<Probe />);
    expect(screen.getByTestId('probe').textContent).toBe('false');
    set({ uid: 'u1', email: 'ana@example.com' });
    expect(screen.getByTestId('probe').textContent).toBe('true');
    set(null);
    expect(screen.getByTestId('probe').textContent).toBe('false');
  });
});
