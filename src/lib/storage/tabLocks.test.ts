import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeTabHub } from '../testing/fakeTabs';
import { browserTabLocks, holdTabLock, tabLockName } from './tabLocks';

afterEach(() => vi.unstubAllGlobals());

describe('tab locks', () => {
  it('run on one name is serialized', async () => {
    const { locks } = fakeTabHub();
    const order: string[] = [];
    let releaseFirst: () => void = () => undefined;
    const first = locks.run('n', () => new Promise<void>((resolve) => {
      order.push('first start');
      releaseFirst = () => {
        order.push('first end');
        resolve();
      };
    }));
    const second = locks.run('n', async () => {
      order.push('second start');
    });
    await Promise.resolve();
    expect(order).toEqual(['first start']);
    releaseFirst();
    await Promise.all([first, second]);
    expect(order).toEqual(['first start', 'first end', 'second start']);
  });

  it('tryRun is false while the name is held and true when free', async () => {
    const { locks } = fakeTabHub();
    let release: () => void = () => undefined;
    const held = locks.run('n', () => new Promise<void>((resolve) => (release = resolve)));
    const task = vi.fn(() => Promise.resolve());
    await expect(locks.tryRun('n', task)).resolves.toBe(false);
    expect(task).not.toHaveBeenCalled();
    release();
    await held;
    await expect(locks.tryRun('n', task)).resolves.toBe(true);
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('holdTabLock holds the tab lock until released', async () => {
    const { locks } = fakeTabHub();
    const release = await holdTabLock(locks, 'x');
    await expect(locks.tryRun(tabLockName('x'), () => Promise.resolve())).resolves.toBe(false);
    release();
    await vi.waitFor(async () => {
      expect(await locks.tryRun(tabLockName('x'), () => Promise.resolve())).toBe(true);
    });
  });

  it('browserTabLocks is null without navigator.locks', () => {
    expect(browserTabLocks()).toBeNull();
  });

  it('browserTabLocks maps run and tryRun onto navigator.locks.request', async () => {
    const request = vi.fn(async (...args: unknown[]) => {
      const fn = args[args.length - 1] as (lock: unknown) => Promise<unknown>;
      const options = args.length === 3 ? (args[1] as { ifAvailable?: boolean }) : undefined;
      return fn(options?.ifAvailable ? null : {});
    });
    vi.stubGlobal('navigator', { locks: { request } });
    const locks = browserTabLocks();
    expect(locks).not.toBeNull();
    const task = vi.fn(() => Promise.resolve());
    await locks!.run('n', task);
    expect(request).toHaveBeenCalledWith('n', expect.any(Function));
    expect(task).toHaveBeenCalledTimes(1);
    await expect(locks!.tryRun('n', task)).resolves.toBe(false);
    expect(request).toHaveBeenLastCalledWith('n', { ifAvailable: true }, expect.any(Function));
    expect(task).toHaveBeenCalledTimes(1);
  });
});
