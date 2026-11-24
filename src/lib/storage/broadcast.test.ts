import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDiagnostics, getDiagnostics } from '../diagnostics';
import { fakeTabHub } from '../testing/fakeTabs';
import { STORAGE_CHANNEL, openStorageBroadcast } from './broadcast';

beforeEach(() => clearDiagnostics());

const flushMicrotasks = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('storage broadcast', () => {
  it('announce reaches the other tab with the keys, not the sender', async () => {
    const hub = fakeTabHub();
    const onA = vi.fn();
    const onB = vi.fn();
    const a = openStorageBroadcast('a', onA, hub.channel);
    openStorageBroadcast('b', onB, hub.channel);
    a.announce(['k1', 'k2']);
    await flushMicrotasks();
    expect(onB).toHaveBeenCalledWith(['k1', 'k2']);
    expect(onA).not.toHaveBeenCalled();
  });

  it('ignores malformed messages and its own id', async () => {
    const onRemote = vi.fn();
    let deliver: (data: unknown) => void = () => undefined;
    openStorageBroadcast('me', onRemote, (name, onMessage) => {
      expect(name).toBe(STORAGE_CHANNEL);
      deliver = onMessage;
      return { post: () => undefined, close: () => undefined };
    });
    for (const data of [
      null,
      'x',
      { v: 2, from: 'o', keys: ['k'] },
      { v: 1, from: 'o' },
      { v: 1, from: 'o', keys: [1] },
      { v: 1, from: 'o', keys: [] },
      { v: 1, from: 'me', keys: ['k'] },
    ]) {
      deliver(data);
    }
    expect(onRemote).not.toHaveBeenCalled();
    deliver({ v: 1, from: 'o', keys: ['k'] });
    expect(onRemote).toHaveBeenCalledWith(['k']);
  });

  it('after close, announce posts nothing and the tab receives nothing', async () => {
    const hub = fakeTabHub();
    const onA = vi.fn();
    const onB = vi.fn();
    const a = openStorageBroadcast('a', onA, hub.channel);
    const b = openStorageBroadcast('b', onB, hub.channel);
    a.close();
    a.announce(['k']);
    b.announce(['k']);
    await flushMicrotasks();
    expect(onA).not.toHaveBeenCalled();
    expect(onB).not.toHaveBeenCalled();
  });

  it('a factory returning null gives no-op functions and one info diagnostic', () => {
    const broadcast = openStorageBroadcast('a', vi.fn(), () => null);
    expect(() => {
      broadcast.announce(['k']);
      broadcast.close();
    }).not.toThrow();
    const entries = getDiagnostics().filter((entry) => entry.message.startsWith('BroadcastChannel unavailable'));
    expect(entries).toHaveLength(1);
    expect(entries[0].level).toBe('info');
  });

  it('a post that throws is recorded as a warning and does not throw', () => {
    const broadcast = openStorageBroadcast('a', vi.fn(), () => ({
      post: () => {
        throw new Error('clone failed');
      },
      close: () => undefined,
    }));
    expect(() => broadcast.announce(['k'])).not.toThrow();
    const entries = getDiagnostics().filter((entry) => entry.message === 'Storage change was not announced');
    expect(entries).toHaveLength(1);
    expect(entries[0].level).toBe('warn');
  });
});
