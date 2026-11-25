import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDiagnostics, getDiagnostics } from '../diagnostics';
import { hasNewerKey } from '../storageSchema';
import { memoryKvStore } from '../testing/memoryKvStore';
import {
  FLUSH_DEBOUNCE_MS,
  FLUSH_FAILED_AFTER,
  FLUSH_MAX_WAIT_MS,
  FLUSH_RETRY_BASE_MS,
  FLUSH_RETRY_MAX_MS,
  QUOTA_HEADROOM_BYTES,
  createCachedPort,
  type CachedPortOptions,
} from './cachedPort';
import { JOURNAL_KEY, readJournal } from './journal';
import { getStorageHealth, resetStorageHealth } from './storageHealth';

const noEstimate = () => Promise.resolve(undefined);

function setup(options: CachedPortOptions = {}, data?: Map<string, string>) {
  const store = memoryKvStore(data);
  const port = createCachedPort(store, { estimate: noEstimate, ...options });
  return { store, port };
}

const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const diagnostics = (message: string) => getDiagnostics().filter((entry) => entry.message === message);

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  clearDiagnostics();
  resetStorageHealth();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('cachedPort reads', () => {
  it('get returns what set stored before any flush', () => {
    const { port } = setup();
    port.set('a', '1');
    expect(port.get('a')).toBe('1');
    expect(port.get('missing')).toBeNull();
  });

  it('get returns null and keys omits a removed key before any flush', () => {
    const { port } = setup({ initial: new Map([['a', '1']]) });
    port.remove('a');
    expect(port.get('a')).toBeNull();
    expect(port.keys()).toEqual([]);
  });

  it('keys lists hydrated and unflushed keys', () => {
    const { port } = setup({ initial: new Map([['a', '1']]) });
    port.set('b', '2');
    expect(port.keys().sort()).toEqual(['a', 'b']);
  });

  it('hasNewerKey is false after the newer key was removed', () => {
    const { port } = setup({ initial: new Map([['x.v1@d1', 'a'], ['x.v2@d1', 'b']]) });
    expect(hasNewerKey(port, 'x.v1', 'x.v1@d1')).toBe(true);
    port.remove('x.v2@d1');
    expect(hasNewerKey(port, 'x.v1', 'x.v1@d1')).toBe(false);
  });

  it('estimateSize counts UTF-16 units of keys and values and follows set, overwrite and remove', () => {
    const { port } = setup({ initial: new Map([['ab', 'cde']]) });
    expect(port.estimateSize()).toBe(5);
    port.set('k', '😀');
    expect(port.estimateSize()).toBe(5 + 1 + 2);
    port.set('k', 'x');
    expect(port.estimateSize()).toBe(5 + 2);
    port.remove('ab');
    expect(port.estimateSize()).toBe(2);
  });
});

describe('cachedPort flush scheduling', () => {
  it('setting the same value again schedules nothing', async () => {
    const { port, store } = setup();
    port.set('a', '1');
    await port.flush();
    port.set('a', '1');
    expect(vi.getTimerCount()).toBe(0);
    await tick(FLUSH_MAX_WAIT_MS);
    expect(store.batches).toHaveLength(1);
  });

  it('flushes once FLUSH_DEBOUNCE_MS after the last write', async () => {
    const { port, store } = setup();
    port.set('a', '1');
    await tick(FLUSH_DEBOUNCE_MS - 1);
    expect(store.batches).toHaveLength(0);
    await tick(1);
    expect(store.batches).toHaveLength(1);
    expect(port.pendingCount()).toBe(0);
  });

  it('continuous writes still flush after FLUSH_MAX_WAIT_MS', async () => {
    const { port, store } = setup();
    for (let t = 0; t < FLUSH_MAX_WAIT_MS; t += 100) {
      port.set('a', String(t));
      await tick(100);
    }
    expect(store.batches).toHaveLength(1);
  });

  it('several writes to one key reach the store as one put of the last value', async () => {
    const { port, store } = setup();
    port.set('a', '1');
    port.set('a', '2');
    port.set('a', '3');
    await port.flush();
    expect(store.batches).toEqual([{ puts: [['a', '3']], deletes: [], options: undefined }]);
  });

  it('puts and deletes of one flush go in one writeBatch call', async () => {
    const { port, store } = setup({ initial: new Map([['a', '1']]) });
    port.set('b', '2');
    port.remove('a');
    await port.flush();
    expect(store.batches).toHaveLength(1);
    expect(store.batches[0].puts).toEqual([['b', '2']]);
    expect(store.batches[0].deletes).toEqual(['a']);
  });

  it('set then remove of a new key before a flush stores nothing for it', async () => {
    const { port, store } = setup();
    port.set('n', '1');
    port.remove('n');
    await port.flush();
    expect(store.batches[0].puts).toEqual([]);
    expect(store.batches[0].deletes).toEqual(['n']);
    expect(store.data.has('n')).toBe(false);
  });

  it('flushes do not overlap: a write during a held flush goes into the next batch', async () => {
    const { port, store } = setup();
    const release = store.hold();
    port.set('a', '1');
    const first = port.flush();
    await tick();
    port.set('b', '2');
    await tick(FLUSH_DEBOUNCE_MS);
    expect(store.batches).toHaveLength(0);
    release();
    await first;
    await port.flush();
    expect(store.batches.map((batch) => batch.puts)).toEqual([[['a', '1']], [['b', '2']]]);
  });

  it('a key changed during a flush stays dirty and is flushed again', async () => {
    const { port, store } = setup();
    const release = store.hold();
    port.set('a', '1');
    const first = port.flush();
    await tick();
    port.set('a', '2');
    release();
    await first;
    expect(port.pendingCount()).toBe(1);
    await port.flush();
    expect(store.data.get('a')).toBe('2');
  });

  it('a key set back to the flushed value during a flush is not written twice', async () => {
    const { port, store } = setup();
    const release = store.hold();
    port.set('a', '1');
    const first = port.flush();
    await tick();
    port.set('a', '2');
    port.set('a', '1');
    release();
    await first;
    expect(port.pendingCount()).toBe(0);
    await tick(FLUSH_MAX_WAIT_MS);
    expect(store.batches).toHaveLength(1);
  });

  it('flush() resolves true when nothing is pending and makes no writeBatch call', async () => {
    const { port, store } = setup();
    const spy = vi.spyOn(store, 'writeBatch');
    await expect(port.flush()).resolves.toBe(true);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('cachedPort failures', () => {
  it('a failed flush keeps the data in the cache, sets health degraded, records one diagnostic and writes the journal', async () => {
    const { port, store } = setup();
    store.failNext(new Error('disk'));
    port.set('a', '1');
    await expect(port.flush()).resolves.toBe(false);
    expect(port.get('a')).toBe('1');
    expect(getStorageHealth()).toEqual({ state: 'degraded', reason: 'flush-error', failures: 1 });
    expect(diagnostics('Storage flush failed')).toHaveLength(1);
    expect(readJournal()).toEqual([['a', '1']]);
  });

  it('retries after FLUSH_RETRY_BASE_MS, then doubles, capped at FLUSH_RETRY_MAX_MS', async () => {
    const { port, store } = setup();
    const spy = vi.spyOn(store, 'writeBatch');
    store.failNext(new Error('disk'), 20);
    port.set('a', '1');
    await port.flush();
    let calls = 1;
    expect(spy).toHaveBeenCalledTimes(calls);
    for (const delay of [FLUSH_RETRY_BASE_MS, 1000, 2000, 4000, 8000, 16_000, FLUSH_RETRY_MAX_MS, FLUSH_RETRY_MAX_MS]) {
      await tick(delay - 1);
      expect(spy).toHaveBeenCalledTimes(calls);
      await tick(1);
      calls += 1;
      expect(spy).toHaveBeenCalledTimes(calls);
    }
  });

  it('FLUSH_FAILED_AFTER consecutive failures set health failed; the next success sets ok, clears the journal and records "saving again"', async () => {
    const { port, store } = setup();
    store.failNext(new Error('disk'), FLUSH_FAILED_AFTER);
    port.set('a', '1');
    await port.flush();
    await tick(FLUSH_RETRY_BASE_MS);
    expect(getStorageHealth().state).toBe('degraded');
    await tick(FLUSH_RETRY_BASE_MS * 2);
    expect(getStorageHealth()).toEqual({ state: 'failed', reason: 'flush-error', failures: FLUSH_FAILED_AFTER });
    await tick(FLUSH_RETRY_BASE_MS * 4);
    expect(getStorageHealth()).toEqual({ state: 'ok', reason: null, failures: 0 });
    expect(localStorage.getItem(JOURNAL_KEY)).toBeNull();
    expect(diagnostics('Storage is saving again')).toHaveLength(1);
    expect(store.data.get('a')).toBe('1');
  });

  it('writes during backoff do not start an earlier flush', async () => {
    const { port, store } = setup();
    const spy = vi.spyOn(store, 'writeBatch');
    store.failNext(new Error('disk'));
    port.set('a', '1');
    await port.flush();
    port.set('b', '2');
    await tick(FLUSH_RETRY_BASE_MS - 1);
    expect(spy).toHaveBeenCalledTimes(1);
    await tick(1);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(store.data.get('b')).toBe('2');
  });

  it('a QuotaExceededError flush sets health failed with reason quota at once', async () => {
    const { port, store } = setup();
    store.failNext(new DOMException('full', 'QuotaExceededError'));
    port.set('a', '1');
    await port.flush();
    expect(getStorageHealth()).toEqual({ state: 'failed', reason: 'quota', failures: 1 });
  });

  it('after a quota failure a growing set throws and leaves the cache unchanged; a smaller value and remove are accepted', async () => {
    const { port, store } = setup();
    port.set('a', 'xxxx');
    store.failNext(new DOMException('full', 'QuotaExceededError'));
    await port.flush();
    expect(() => port.set('a', 'xxxxx')).toThrowError(expect.objectContaining({ name: 'QuotaExceededError' }));
    expect(port.get('a')).toBe('xxxx');
    expect(port.estimateSize()).toBe(5);
    expect(() => port.set('a', 'x')).not.toThrow();
    expect(() => port.remove('a')).not.toThrow();
    expect(port.get('a')).toBeNull();
  });

  it('set throws QuotaExceededError when usage plus pending bytes plus headroom exceeds the estimated quota', async () => {
    const { port } = setup({ estimate: () => Promise.resolve({ usage: 100, quota: QUOTA_HEADROOM_BYTES + 110 }) });
    await tick();
    expect(() => port.set('a', 'xxxxx')).toThrowError(expect.objectContaining({ name: 'QuotaExceededError' }));
    expect(port.get('a')).toBeNull();
    expect(() => port.set('a', 'xx')).not.toThrow();
  });

  it('set does not throw when no estimate is available or when it rejects', async () => {
    const big = 'x'.repeat(10_000);
    const none = setup();
    await tick();
    expect(() => none.port.set('a', big)).not.toThrow();
    const rejecting = setup({ estimate: () => Promise.reject(new Error('no estimate')) });
    await tick();
    expect(() => rejecting.port.set('a', big)).not.toThrow();
  });

  it('the estimate is refreshed after a successful flush', async () => {
    const estimate = vi.fn(noEstimate);
    const { port } = setup({ estimate });
    expect(estimate).toHaveBeenCalledTimes(1);
    port.set('a', '1');
    await port.flush();
    expect(estimate).toHaveBeenCalledTimes(2);
  });
});

describe('cachedPort leaving the page', () => {
  it('persistNow writes the journal synchronously and starts a flush without waiting for the timer', async () => {
    const { port, store } = setup();
    port.set('a', '1');
    port.persistNow();
    expect(readJournal()).toEqual([['a', '1']]);
    await tick();
    expect(store.batches).toHaveLength(1);
    expect(store.data.get('a')).toBe('1');
  });

  it('after persistNow every write updates the journal at once; after resume writes are debounced again', async () => {
    const { port, store } = setup();
    port.set('a', '1');
    port.persistNow();
    port.set('b', '2');
    expect(readJournal()).toEqual([['a', '1'], ['b', '2']]);
    await tick();
    expect(localStorage.getItem(JOURNAL_KEY)).toBeNull();
    port.resume();
    port.set('c', '3');
    expect(localStorage.getItem(JOURNAL_KEY)).toBeNull();
    const before = store.batches.length;
    await tick(FLUSH_DEBOUNCE_MS);
    expect(store.batches).toHaveLength(before + 1);
  });

  it('a successful flush clears the journal; with writes left in urgent mode it writes a new one', async () => {
    const { port, store } = setup();
    const release1 = store.hold();
    port.set('a', '1');
    port.persistNow();
    await tick();
    port.set('b', '2');
    expect(readJournal()).toEqual([['a', '1'], ['b', '2']]);
    const release2 = store.hold();
    release1();
    await tick();
    expect(readJournal()).toEqual([['b', '2']]);
    release2();
    await tick();
    expect(localStorage.getItem(JOURNAL_KEY)).toBeNull();
    expect(store.data.get('b')).toBe('2');
  });

  it('dispose stops the timers; reads still work and flush() still writes', async () => {
    const { port, store } = setup();
    port.set('a', '1');
    port.dispose();
    expect(vi.getTimerCount()).toBe(0);
    await tick(FLUSH_MAX_WAIT_MS);
    expect(store.batches).toHaveLength(0);
    expect(port.get('a')).toBe('1');
    await expect(port.flush()).resolves.toBe(true);
    expect(store.data.get('a')).toBe('1');
  });

  it('initialDirty keys are written by the first flush with their values from initial', async () => {
    const { port, store } = setup({ initial: new Map([['a', '1'], ['b', '2']]), initialDirty: ['a'] });
    await port.flush();
    expect(store.batches).toEqual([{ puts: [['a', '1']], deletes: [], options: undefined }]);
  });
});

describe('cachedPort applyRemote and onCommit', () => {
  it('applyRemote adopts a value stored by another tab without flushing', async () => {
    const { port, store } = setup();
    store.data.set('k', 'v');
    await port.applyRemote(['k']);
    expect(port.get('k')).toBe('v');
    expect(port.pendingCount()).toBe(0);
    expect(store.batches).toHaveLength(0);
  });

  it('applyRemote drops a key deleted by another tab', async () => {
    const { port, store } = setup({ initial: new Map([['k', 'v']]) });
    store.data.delete('k');
    await port.applyRemote(['k']);
    expect(port.get('k')).toBeNull();
    expect(port.keys()).toEqual([]);
  });

  it('estimateSize follows an adopted add, change and delete', async () => {
    const { port, store } = setup();
    store.data.set('k', 'vv');
    await port.applyRemote(['k']);
    expect(port.estimateSize()).toBe(3);
    store.data.set('k', 'v');
    await port.applyRemote(['k']);
    expect(port.estimateSize()).toBe(2);
    store.data.delete('k');
    await port.applyRemote(['k']);
    expect(port.estimateSize()).toBe(0);
  });

  it('applyRemote does not overwrite a key with an unflushed local write', async () => {
    const { port, store } = setup();
    port.set('k', 'mine');
    store.data.set('k', 'theirs');
    await port.applyRemote(['k']);
    expect(port.get('k')).toBe('mine');
    await port.flush();
    expect(store.data.get('k')).toBe('mine');
  });

  it('applyRemote waits for a flush in progress and keeps a key set meanwhile', async () => {
    const { port, store } = setup();
    port.set('a', '1');
    const release = store.hold();
    const flushed = port.flush();
    store.data.set('k', 'theirs');
    let applied = false;
    const remote = port.applyRemote(['k']).then(() => {
      applied = true;
    });
    port.set('k', 'mine');
    await tick();
    expect(applied).toBe(false);
    release();
    await flushed;
    await remote;
    expect(applied).toBe(true);
    expect(port.get('k')).toBe('mine');
  });

  it('a failing re-read resolves, leaves the cache and records one diagnostic', async () => {
    const { port, store } = setup({ initial: new Map([['k', 'v']]) });
    store.getMany = () => Promise.reject(new Error('read failed'));
    await expect(port.applyRemote(['k'])).resolves.toEqual([]);
    expect(port.get('k')).toBe('v');
    expect(diagnostics('Storage re-read failed')).toHaveLength(1);
  });

  it('onCommit gets the batch keys once per committed flush, not for a failed one', async () => {
    const onCommit = vi.fn();
    const { port, store } = setup({ onCommit, initial: new Map([['gone', 'x']]) });
    port.set('a', '1');
    port.remove('gone');
    store.failNext(new Error('nope'));
    await port.flush();
    expect(onCommit).not.toHaveBeenCalled();
    await port.flush();
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit.mock.calls[0][0].sort()).toEqual(['a', 'gone']);
  });

  it('a throwing onCommit does not fail the flush', async () => {
    const { port } = setup({
      onCommit: () => {
        throw new Error('boom');
      },
    });
    port.set('a', '1');
    await expect(port.flush()).resolves.toBe(true);
    expect(diagnostics('Storage change was not announced')).toHaveLength(1);
  });

  it('journalKey moves the journal off the default key', async () => {
    const journalKey = 'bpmn-studio.journal.v1.t';
    const { port } = setup({ journalKey });
    port.set('a', '1');
    port.persistNow();
    expect(readJournal(journalKey)).toEqual([['a', '1']]);
    expect(localStorage.getItem(JOURNAL_KEY)).toBeNull();
    await port.flush();
    expect(localStorage.getItem(journalKey)).toBeNull();
  });
});

describe('cachedPort refresh', () => {
  it('PR1: adopts a value committed by another port on the same store and returns its key', async () => {
    const data = new Map<string, string>();
    const a = setup({}, data);
    const b = setup({}, data);
    a.port.set('p.k', 'v');
    await a.port.flush();
    expect(await b.port.refresh(['p.'])).toEqual(['p.k']);
    expect(b.port.get('p.k')).toBe('v');
    expect(b.port.pendingCount()).toBe(0);
  });

  it('PR2: drops a key deleted in the store', async () => {
    const { port, store } = setup({ initial: new Map([['p.k', 'v'], ['other', 'x']]) });
    store.data.delete('p.k');
    expect(await port.refresh(['p.'])).toEqual(['p.k']);
    expect(port.get('p.k')).toBeNull();
    expect(port.get('other')).toBe('x');
  });

  it('PR3: keeps this port\'s dirty key', async () => {
    const { port, store } = setup();
    port.set('p.k', 'mine');
    store.data.set('p.k', 'theirs');
    expect(await port.refresh(['p.'])).toEqual([]);
    expect(port.get('p.k')).toBe('mine');
  });

  it('re-reads exact keys outside the prefixes', async () => {
    const { port, store } = setup();
    store.data.set('x.1', 'v');
    expect(await port.refresh([], ['x.1'])).toEqual(['x.1']);
    expect(port.get('x.1')).toBe('v');
  });
});
