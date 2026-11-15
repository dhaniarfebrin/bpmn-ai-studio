import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setCurrentLocale } from '@/i18n';
import type { Conflict, SyncStatus } from '@/lib/cloud/syncEngine';
import type { AuthProvider } from '@/lib/cloud/authClient';
import type { ApiClient } from '@/lib/cloud/apiClient';
import { CloudControl } from './CloudControl';
import { ConflictDialog } from './ConflictDialog';
import { FirstRunSetup } from './FirstRunSetup';
import { ShareDialog } from './ShareDialog';

// A fake engine, auth and API: no network, no storage of the sync state.
const fakes = vi.hoisted(() => ({ runtime: null as unknown, rev: 0 }));
vi.mock('./cloudRuntime', () => ({ getCloud: () => fakes.runtime }));
vi.mock('@/lib/cloud/syncState', () => ({
  readDiagramSync: () => (fakes.rev === 0 ? null : { cloudId: 'cloud-1', rev: fakes.rev, dirty: false }),
}));
vi.mock('@/lib/workspace', () => ({ getPageDiagramId: () => 'local-1', getActiveDiagramName: () => 'Leave request' }));

const SIGNED_OUT: SyncStatus = { phase: 'signedOut', error: null, conflicts: [], lastSyncedAt: null, user: null, pending: false, offline: false, remoteUpdate: false, copied: null };
const SIGNED_IN: SyncStatus = { ...SIGNED_OUT, phase: 'idle', user: { uid: 'u1', email: 'ana@example.com' } };
const CONFLICT: Conflict = { localId: 'local-1', name: 'Leave request', server: { client_id: 'cloud-1', name: 'Leave request', rev: 4, schema_version: 1, updated_at: '', deleted: false, doc: {} } };

function fakeRuntime(initial: SyncStatus, over: { signIn?: AuthProvider['signIn']; api?: Partial<ApiClient> } = {}) {
  let status = initial;
  const listeners = new Set<() => void>();
  const engine = {
    start: vi.fn(() => () => {}),
    sync: vi.fn(async () => {}),
    resolveConflict: vi.fn(),
    getStatus: () => status,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  const auth: AuthProvider = {
    signIn: over.signIn ?? vi.fn(async () => {}),
    signOut: vi.fn(async () => {}),
    getToken: async () => 'token',
    onChange: () => () => {},
  };
  fakes.runtime = { engine, auth, api: { createShare: vi.fn(), revokeShare: vi.fn(), ...over.api } };
  return {
    engine,
    auth,
    set(next: Partial<SyncStatus>) {
      status = { ...status, ...next };
      act(() => listeners.forEach((l) => l()));
    },
  };
}

beforeEach(() => {
  fakes.rev = 0;
  fakes.runtime = null;
  setCurrentLocale('en');
});
afterEach(() => {
  cleanup();
  setCurrentLocale('en');
});

describe('CloudControl', () => {
  it('renders nothing when the cloud feature is off', () => {
    const { container } = render(<CloudControl />);
    expect(container.innerHTML).toBe('');
  });

  it('shows a sign-in button when signed out and calls signIn', () => {
    const f = fakeRuntime(SIGNED_OUT);
    render(<CloudControl />);
    fireEvent.click(screen.getByTestId('cloud-sign-in'));
    expect(f.auth.signIn).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('cloud-status')).toBeNull();
    expect(f.engine.start).toHaveBeenCalled();
  });

  it('flags a failed sign-in on the button', async () => {
    fakeRuntime(SIGNED_OUT, { signIn: () => Promise.reject(new Error('popup closed')) });
    render(<CloudControl />);
    await act(async () => fireEvent.click(screen.getByTestId('cloud-sign-in')));
    expect(screen.getByTestId('cloud-sign-in').getAttribute('title')).toBe('Sign-in did not finish. Try again.');
  });

  it('shows the signed-in account and the synced status, and signs out', () => {
    const f = fakeRuntime(SIGNED_IN);
    render(<CloudControl />);
    const status = screen.getByTestId('cloud-status');
    expect(status.textContent).toContain('Synced');
    expect(status.getAttribute('title')).toBe('Signed in as ana@example.com');
    fireEvent.click(screen.getByTestId('cloud-account'));
    fireEvent.click(screen.getByTestId('cloud-sign-out'));
    expect(f.auth.signOut).toHaveBeenCalledTimes(1);
  });

  it('follows the engine: syncing, then an error with its explanation', () => {
    const f = fakeRuntime(SIGNED_IN);
    render(<CloudControl />);
    f.set({ phase: 'syncing' });
    expect(screen.getByTestId('cloud-status').textContent).toContain('Syncing...');
    f.set({ phase: 'error', error: 'network' });
    expect(screen.getByTestId('cloud-status').textContent).toContain('Sync problem');
    expect(screen.getByTestId('cloud-status').getAttribute('title')).toBe(
      'Cannot reach the server. Retrying on the next change.',
    );
  });

  it('shows Saving while a push is pending and Offline when the server cannot be reached', () => {
    const f = fakeRuntime(SIGNED_IN);
    render(<CloudControl />);
    f.set({ pending: true });
    expect(screen.getByTestId('cloud-status').textContent).toContain('Saving...');
    f.set({ pending: true, offline: true, phase: 'error', error: 'network' });
    const status = screen.getByTestId('cloud-status');
    expect(status.textContent).toContain('Offline');
    expect(status.getAttribute('title')).toContain('kept on this device');
    f.set({ pending: false, offline: false, phase: 'idle', error: null });
    expect(screen.getByTestId('cloud-status').textContent).toContain('Synced');
  });

  it('a click on the status runs a sync', () => {
    const f = fakeRuntime(SIGNED_IN);
    render(<CloudControl />);
    fireEvent.click(screen.getByTestId('cloud-status'));
    expect(f.engine.sync).toHaveBeenCalledTimes(1);
  });

  it('shows the share button only once the diagram is on the server (rev above 0)', () => {
    fakeRuntime(SIGNED_IN);
    const { unmount } = render(<CloudControl />);
    expect(screen.queryByTestId('cloud-share')).toBeNull();
    unmount();
    fakes.rev = 1;
    render(<CloudControl />);
    expect(screen.getByTestId('cloud-share')).toBeTruthy();
  });

  it('opens the conflict dialog on a conflict and routes the choices to the engine', () => {
    const f = fakeRuntime({ ...SIGNED_IN, conflicts: [CONFLICT] });
    render(<CloudControl />);
    expect(screen.getByTestId('cloud-status').textContent).toContain('Conflict');
    fireEvent.click(screen.getByTestId('cloud-keep-mine'));
    expect(f.engine.resolveConflict).toHaveBeenCalledWith('local-1', 'copy');
    fireEvent.click(screen.getByTestId('cloud-use-server'));
    expect(f.engine.resolveConflict).toHaveBeenCalledWith('local-1', 'server');
  });

  it('"Decide later" hides the dialog and the status click does not sync', () => {
    const f = fakeRuntime({ ...SIGNED_IN, conflicts: [CONFLICT] });
    render(<CloudControl />);
    fireEvent.click(screen.getByText('Decide later'));
    expect(screen.queryByTestId('cloud-conflict')).toBeNull();
    fireEvent.click(screen.getByTestId('cloud-status'));
    expect(f.engine.sync).not.toHaveBeenCalled();
    expect(screen.getByTestId('cloud-conflict')).toBeTruthy();
  });

  it('uses the Indonesian strings after a locale change', () => {
    fakeRuntime(SIGNED_OUT);
    render(<CloudControl />);
    expect(screen.getByTestId('cloud-sign-in').textContent).toBe('Sign in');
    act(() => setCurrentLocale('id'));
    expect(screen.getByTestId('cloud-sign-in').getAttribute('aria-label')).not.toBe('Sign in');
    expect(screen.getByTestId('cloud-sign-in').textContent).not.toBe('Sign in');
  });
});

describe('ConflictDialog', () => {
  it('stays closed without a conflict', () => {
    render(<ConflictDialog conflict={null} onResolve={vi.fn()} onLater={vi.fn()} />);
    expect(screen.queryByTestId('cloud-conflict')).toBeNull();
  });

  it('names the diagram and calls onResolve with the right choice', () => {
    const onResolve = vi.fn();
    render(<ConflictDialog conflict={CONFLICT} onResolve={onResolve} onLater={vi.fn()} />);
    expect(screen.getByText('Two versions of "Leave request"')).toBeTruthy();
    fireEvent.click(screen.getByText('Use the other version'));
    expect(onResolve).toHaveBeenLastCalledWith('local-1', 'server');
    fireEvent.click(screen.getByText('Keep mine as a copy'));
    expect(onResolve).toHaveBeenLastCalledWith('local-1', 'copy');
  });

  it('closing calls onLater and resolves nothing', () => {
    const onResolve = vi.fn();
    const onLater = vi.fn();
    render(<ConflictDialog conflict={CONFLICT} onResolve={onResolve} onLater={onLater} />);
    fireEvent.click(screen.getByText('Decide later'));
    expect(onLater).toHaveBeenCalled();
    expect(onResolve).not.toHaveBeenCalled();
  });

  it('is translated to Indonesian', () => {
    setCurrentLocale('id');
    render(<ConflictDialog conflict={CONFLICT} onResolve={vi.fn()} onLater={vi.fn()} />);
    expect(screen.getByText('Dua versi "Leave request"')).toBeTruthy();
    expect(screen.getByText('Pakai versi lain')).toBeTruthy();
    expect(screen.getByText('Simpan milik saya sebagai salinan')).toBeTruthy();
  });
});

describe('ShareDialog', () => {
  const TOKEN = 'AAAAAAAAAAAAAAAAAAAAAA';
  const share = { id: 'share-1', token: TOKEN, created_at: '', expires_at: null };

  function open(api: Pick<ApiClient, 'createShare' | 'revokeShare'>) {
    render(<ShareDialog api={api} cloudId="cloud-1" name="Leave request" />);
    fireEvent.click(screen.getByTestId('cloud-share'));
  }

  it('creates a link for the cloud id and shows it once', async () => {
    const api = { createShare: vi.fn().mockResolvedValue(share), revokeShare: vi.fn() };
    open(api);
    expect(screen.getByText('Share "Leave request"')).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByTestId('cloud-share-create')));
    expect(api.createShare).toHaveBeenCalledWith('cloud-1');
    expect((screen.getByTestId('cloud-share-link') as HTMLInputElement).value).toBe(`${window.location.origin}/s/${TOKEN}`);
    expect(screen.getByText(/shown only now/)).toBeTruthy();
  });

  it('copies the link to the clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    open({ createShare: vi.fn().mockResolvedValue(share), revokeShare: vi.fn() });
    await act(async () => fireEvent.click(screen.getByTestId('cloud-share-create')));
    await act(async () => fireEvent.click(screen.getByTestId('cloud-share-copy')));
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/s/${TOKEN}`);
    expect(screen.getByTestId('cloud-share-copy').textContent).toBe('Copied');
  });

  it('revokes by the share id and clears the link', async () => {
    const api = { createShare: vi.fn().mockResolvedValue(share), revokeShare: vi.fn().mockResolvedValue(undefined) };
    open(api);
    await act(async () => fireEvent.click(screen.getByTestId('cloud-share-create')));
    await act(async () => fireEvent.click(screen.getByTestId('cloud-share-revoke')));
    expect(api.revokeShare).toHaveBeenCalledWith('share-1');
    expect(screen.queryByTestId('cloud-share-link')).toBeNull();
    expect(screen.getByTestId('cloud-share-message').textContent).toBe('The link no longer works.');
  });

  it('says so when the diagram is not on the server yet (null share)', async () => {
    open({ createShare: vi.fn().mockResolvedValue(null), revokeShare: vi.fn() });
    await act(async () => fireEvent.click(screen.getByTestId('cloud-share-create')));
    expect(screen.getByTestId('cloud-share-message').textContent).toContain('not on the server yet');
    expect(screen.queryByTestId('cloud-share-link')).toBeNull();
  });

  it('shows a failure message when creating throws, and keeps the revoke error visible', async () => {
    const api = { createShare: vi.fn().mockRejectedValue(new Error('500')), revokeShare: vi.fn().mockRejectedValue(new Error('500')) };
    open(api);
    await act(async () => fireEvent.click(screen.getByTestId('cloud-share-create')));
    expect(screen.getByTestId('cloud-share-message').textContent).toContain('could not be created or revoked');
    api.createShare.mockResolvedValue(share);
    await act(async () => fireEvent.click(screen.getByTestId('cloud-share-create')));
    await act(async () => fireEvent.click(screen.getByTestId('cloud-share-revoke')));
    expect(screen.getByTestId('cloud-share-message').textContent).toContain('could not be created or revoked');
    expect(screen.getByTestId('cloud-share-link')).toBeTruthy(); // not revoked: the link is still shown
  });

  it('is translated to Indonesian', () => {
    setCurrentLocale('id');
    open({ createShare: vi.fn(), revokeShare: vi.fn() });
    expect(screen.getByText('Bagikan "Leave request"')).toBeTruthy();
    expect(screen.getByTestId('cloud-share-create').textContent).toBe('Buat tautan');
  });
});

describe('FirstRunSetup', () => {
  const setup = (over: { onClose?: () => void; onUseKey?: () => void } = {}) =>
    render(<FirstRunSetup open onClose={over.onClose ?? (() => {})} onUseKey={over.onUseKey ?? (() => {})} />);

  it('renders nothing when the cloud feature is off', () => {
    const { container } = setup();
    expect(container.innerHTML).toBe('');
  });

  it('signed out: three choices, one per goal; sign in calls signIn', () => {
    const f = fakeRuntime(SIGNED_OUT);
    const onUseKey = vi.fn();
    const onClose = vi.fn();
    setup({ onUseKey, onClose });
    expect(screen.getByRole('heading').textContent).toBe('How would you like to start?');
    fireEvent.click(screen.getByTestId('setup-sign-in'));
    expect(f.auth.signIn).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('setup-use-key'));
    expect(onUseKey).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('setup-explore'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows a failed sign-in', async () => {
    fakeRuntime(SIGNED_OUT, { signIn: () => Promise.reject(new Error('popup closed')) });
    setup();
    await act(async () => fireEvent.click(screen.getByTestId('setup-sign-in')));
    expect(screen.getByRole('alert').textContent).toBe('Sign-in did not finish. Try again.');
    expect((screen.getByTestId('setup-sign-in') as HTMLButtonElement).disabled).toBe(false);
  });

  it('signed in: moves to the one missing step, the API key, and can be skipped', () => {
    const f = fakeRuntime(SIGNED_OUT);
    const onUseKey = vi.fn();
    const onClose = vi.fn();
    setup({ onUseKey, onClose });
    f.set({ user: { uid: 'u1', email: 'ana@example.com' }, phase: 'idle' });
    expect(screen.getByRole('heading').textContent).toBe('You are signed in');
    expect(screen.getByTestId('first-run-setup').textContent).toContain('Signed in as ana@example.com');
    expect(screen.queryByTestId('setup-sign-in')).toBeNull();
    fireEvent.click(screen.getByTestId('setup-add-key'));
    expect(onUseKey).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('setup-later'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('is translated to Indonesian', () => {
    setCurrentLocale('id');
    fakeRuntime(SIGNED_OUT);
    setup();
    expect(screen.getByRole('heading').textContent).toBe('Mau mulai dari mana?');
  });
});
