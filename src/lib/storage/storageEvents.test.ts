import { describe, expect, it, vi } from 'vitest';
import { emitStorageChange, subscribeStorageChange } from './storageEvents';

describe('storageEvents', () => {
  it('a listener gets the emitted keys', () => {
    const listener = vi.fn();
    const stop = subscribeStorageChange(listener);
    emitStorageChange(['a', 'b']);
    expect(listener).toHaveBeenCalledWith(['a', 'b']);
    stop();
  });

  it('unsubscribe stops it', () => {
    const listener = vi.fn();
    subscribeStorageChange(listener)();
    emitStorageChange(['a']);
    expect(listener).not.toHaveBeenCalled();
  });

  it('an empty list calls nobody', () => {
    const listener = vi.fn();
    const stop = subscribeStorageChange(listener);
    emitStorageChange([]);
    expect(listener).not.toHaveBeenCalled();
    stop();
  });
});
