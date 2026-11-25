import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getStoragePort, isLocalStorageAdapter, setStoragePort } from './storagePort';
import { memoryStoragePort } from './testing/memoryStoragePort';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  setStoragePort(null);
});

describe('getStoragePort', () => {
  it('returns the localStorage adapter by default', () => {
    getStoragePort()!.set('k', 'v');
    expect(localStorage.getItem('k')).toBe('v');
  });

  it('returns the installed port after setStoragePort', () => {
    const memory = memoryStoragePort();
    setStoragePort(memory);
    expect(getStoragePort()).toBe(memory);
    getStoragePort()!.set('k', 'v');
    expect(localStorage.getItem('k')).toBeNull();
    expect(memory.data.get('k')).toBe('v');
  });

  it('goes back to localStorage after setStoragePort(null)', () => {
    setStoragePort(memoryStoragePort());
    setStoragePort(null);
    getStoragePort()!.set('k', 'v');
    expect(localStorage.getItem('k')).toBe('v');
  });
});

describe('isLocalStorageAdapter', () => {
  it('SP1 is true for the default adapter and false for another port', () => {
    expect(isLocalStorageAdapter(getStoragePort()!)).toBe(true);
    expect(isLocalStorageAdapter(memoryStoragePort())).toBe(false);
  });
});
