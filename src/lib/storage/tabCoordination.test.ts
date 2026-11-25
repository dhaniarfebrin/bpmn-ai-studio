import { afterEach, describe, expect, it, vi } from 'vitest';
import { NAVIGATE_FLUSH_WAIT_MS, afterFlush, setTabCoordination, type TabCoordination } from './tabCoordination';

const coordination = (flush: () => Promise<boolean>): TabCoordination => ({
  locks: { run: () => Promise.resolve(), tryRun: () => Promise.resolve(true) },
  refresh: () => Promise.resolve(),
  flush,
});

describe('afterFlush', () => {
  afterEach(() => {
    setTabCoordination(null);
    vi.useRealTimers();
  });

  it('TC1: runs synchronously without coordination', () => {
    const go = vi.fn();
    afterFlush(go);
    expect(go).toHaveBeenCalledTimes(1);
  });

  it('TC2: runs once after the flush resolves', async () => {
    let resolve: (ok: boolean) => void = () => undefined;
    setTabCoordination(coordination(() => new Promise<boolean>((r) => (resolve = r))));
    const go = vi.fn();
    afterFlush(go);
    expect(go).not.toHaveBeenCalled();
    resolve(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(go).toHaveBeenCalledTimes(1);
  });

  it('TC3: runs after the wait when the flush hangs, and only once', async () => {
    vi.useFakeTimers();
    setTabCoordination(coordination(() => new Promise<boolean>(() => undefined)));
    const go = vi.fn();
    afterFlush(go);
    await vi.advanceTimersByTimeAsync(NAVIGATE_FLUSH_WAIT_MS - 1);
    expect(go).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(go).toHaveBeenCalledTimes(1);
  });
});
