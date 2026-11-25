import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDiagnostics, getDiagnostics } from '../diagnostics';
import { fakeTabHub } from '../testing/fakeTabs';
import { memoryKvStore } from '../testing/memoryKvStore';
import { JOURNAL_KEY, journalKeyOf, writeJournal } from './journal';
import { replayJournal, replayOrphanJournals, watchJournals } from './journalSweep';
import { holdTabLock } from './tabLocks';

beforeEach(() => {
  localStorage.clear();
  clearDiagnostics();
});

const record = (at: string, writes: Array<[string, string | null]>) => JSON.stringify({ version: 1, at, writes });

describe('replayJournal', () => {
  it('writes puts and deletes in one strict batch, removes the journal and returns the keys', async () => {
    const store = memoryKvStore(new Map([['gone', 'x']]));
    writeJournal([['a', '1'], ['gone', null]], journalKeyOf('t'));
    await expect(replayJournal(store, journalKeyOf('t'))).resolves.toEqual(['a', 'gone']);
    expect(store.batches).toHaveLength(1);
    expect(store.batches[0].options).toEqual({ durability: 'strict' });
    expect([...store.data]).toEqual([['a', '1']]);
    expect(localStorage.getItem(journalKeyOf('t'))).toBeNull();
  });

  it('a failing batch leaves the journal, returns [] and records a diagnostic', async () => {
    const store = memoryKvStore();
    store.failNext(new Error('nope'));
    writeJournal([['a', '1']], journalKeyOf('t'));
    await expect(replayJournal(store, journalKeyOf('t'))).resolves.toEqual([]);
    expect(localStorage.getItem(journalKeyOf('t'))).not.toBeNull();
    expect(getDiagnostics().filter((e) => e.message === 'Journal replay failed')).toHaveLength(1);
  });

  it('an unreadable journal is removed without a batch', async () => {
    const store = memoryKvStore();
    localStorage.setItem(journalKeyOf('t'), '{nope');
    await expect(replayJournal(store, journalKeyOf('t'))).resolves.toEqual([]);
    expect(localStorage.getItem(journalKeyOf('t'))).toBeNull();
    expect(store.batches).toHaveLength(0);
  });
});

describe('replayOrphanJournals', () => {
  it('skips the own key and live tabs, replays dead tabs and the legacy key', async () => {
    const { locks } = fakeTabHub();
    const store = memoryKvStore();
    writeJournal([['own', '1']], journalKeyOf('me'));
    writeJournal([['live', '1']], journalKeyOf('live'));
    writeJournal([['dead', '1']], journalKeyOf('dead'));
    writeJournal([['legacy', '1']]);
    const release = await holdTabLock(locks, 'live');
    const replayed = await replayOrphanJournals(store, journalKeyOf('me'), locks);
    expect(replayed.sort()).toEqual(['dead', 'legacy']);
    expect(localStorage.getItem(journalKeyOf('live'))).not.toBeNull();
    expect(localStorage.getItem(journalKeyOf('me'))).not.toBeNull();
    expect(localStorage.getItem(journalKeyOf('dead'))).toBeNull();
    expect(localStorage.getItem(JOURNAL_KEY)).toBeNull();
    release();
  });

  it('without locks it replays every key except the own one', async () => {
    const store = memoryKvStore();
    writeJournal([['own', '1']], journalKeyOf('me'));
    writeJournal([['other', '1']], journalKeyOf('other'));
    const replayed = await replayOrphanJournals(store, journalKeyOf('me'), null);
    expect(replayed).toEqual(['other']);
    expect(localStorage.getItem(journalKeyOf('me'))).not.toBeNull();
  });

  it('with two orphans on the same key the later `at` wins', async () => {
    const { locks } = fakeTabHub();
    const store = memoryKvStore();
    localStorage.setItem(journalKeyOf('late'), record('2026-01-02T00:00:00.000Z', [['k', 'late']]));
    localStorage.setItem(journalKeyOf('early'), record('2026-01-01T00:00:00.000Z', [['k', 'early']]));
    await replayOrphanJournals(store, journalKeyOf('me'), locks);
    expect(store.data.get('k')).toBe('late');
  });
});

describe('watchJournals', () => {
  const storageEvent = (key: string | null, newValue: string | null) => new StorageEvent('storage', { key, newValue });

  it('replays a dead tab journal once its lock is released', async () => {
    const { locks } = fakeTabHub();
    const store = memoryKvStore();
    const onReplayed = vi.fn();
    const stop = watchJournals({ store, ownKey: journalKeyOf('me'), locks, onReplayed });
    writeJournal([['k', 'v']], journalKeyOf('a'));
    const release = await holdTabLock(locks, 'a');
    window.dispatchEvent(storageEvent(journalKeyOf('a'), 'x'));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(onReplayed).not.toHaveBeenCalled();
    release();
    await vi.waitFor(() => expect(onReplayed).toHaveBeenCalledWith(['k']));
    expect(store.data.get('k')).toBe('v');
    expect(localStorage.getItem(journalKeyOf('a'))).toBeNull();
    stop();
  });

  it('ignores the own key, the legacy key, other keys, removals and repeats', () => {
    const { locks } = fakeTabHub();
    const run = vi.spyOn(locks, 'run');
    const stop = watchJournals({ store: memoryKvStore(), ownKey: journalKeyOf('me'), locks, onReplayed: vi.fn() });
    window.dispatchEvent(storageEvent(journalKeyOf('me'), 'x'));
    window.dispatchEvent(storageEvent(JOURNAL_KEY, 'x'));
    window.dispatchEvent(storageEvent('other', 'x'));
    window.dispatchEvent(storageEvent(journalKeyOf('a'), null));
    expect(run).not.toHaveBeenCalled();
    window.dispatchEvent(storageEvent(journalKeyOf('a'), 'x'));
    window.dispatchEvent(storageEvent(journalKeyOf('a'), 'y'));
    expect(run).toHaveBeenCalledTimes(1);
    stop();
  });

  it('after stop a later event and a queued request replay nothing', async () => {
    const { locks } = fakeTabHub();
    const store = memoryKvStore();
    const onReplayed = vi.fn();
    writeJournal([['k', 'v']], journalKeyOf('a'));
    const release = await holdTabLock(locks, 'a');
    const stop = watchJournals({ store, ownKey: journalKeyOf('me'), locks, onReplayed });
    window.dispatchEvent(storageEvent(journalKeyOf('a'), 'x'));
    stop();
    window.dispatchEvent(storageEvent(journalKeyOf('b'), 'x'));
    release();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(onReplayed).not.toHaveBeenCalled();
    expect(store.batches).toHaveLength(0);
  });
});
