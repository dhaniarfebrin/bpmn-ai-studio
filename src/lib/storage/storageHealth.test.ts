import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getStorageHealth, resetStorageHealth, setStorageHealth, subscribeStorageHealth } from './storageHealth';

beforeEach(() => {
  resetStorageHealth();
});

describe('storageHealth', () => {
  it('starts ok with no reason', () => {
    expect(getStorageHealth()).toEqual({ state: 'ok', reason: null, failures: 0 });
  });

  it('notifies subscribers on a change and returns a new object', () => {
    const before = getStorageHealth();
    const listener = vi.fn();
    subscribeStorageHealth(listener);
    setStorageHealth({ state: 'degraded', reason: 'flush-error', failures: 1 });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getStorageHealth()).not.toBe(before);
    expect(getStorageHealth().state).toBe('degraded');
  });

  it('does not notify when nothing changed', () => {
    setStorageHealth({ state: 'failed', reason: 'quota', failures: 2 });
    const current = getStorageHealth();
    const listener = vi.fn();
    subscribeStorageHealth(listener);
    setStorageHealth({ state: 'failed', reason: 'quota', failures: 2 });
    expect(listener).not.toHaveBeenCalled();
    expect(getStorageHealth()).toBe(current);
  });

  it('unsubscribe stops notifications; resetStorageHealth returns to ok', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeStorageHealth(listener);
    unsubscribe();
    setStorageHealth({ state: 'failed', reason: 'closed', failures: 0 });
    expect(listener).not.toHaveBeenCalled();
    resetStorageHealth();
    expect(getStorageHealth()).toEqual({ state: 'ok', reason: null, failures: 0 });
  });
});
