import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDiagnostics, getDiagnostics } from './diagnostics';
import { requestPersistentStorage } from './persistStorage';

beforeEach(() => {
  localStorage.clear();
  clearDiagnostics();
});
afterEach(() => vi.unstubAllGlobals());

const messages = () => getDiagnostics().map((e) => `${e.level} ${e.message}`);

describe('requestPersistentStorage', () => {
  it('records when persistence is granted', async () => {
    const persist = vi.fn().mockResolvedValue(true);
    vi.stubGlobal('navigator', { storage: { persist } });
    await requestPersistentStorage();
    expect(persist).toHaveBeenCalledTimes(1);
    expect(messages()).toEqual(['info Persistent storage granted']);
  });

  it('records when persistence is denied', async () => {
    vi.stubGlobal('navigator', { storage: { persist: vi.fn().mockResolvedValue(false) } });
    await requestPersistentStorage();
    expect(messages()).toEqual(['info Persistent storage denied']);
  });

  it('records when the API is missing', async () => {
    vi.stubGlobal('navigator', {});
    await requestPersistentStorage();
    expect(messages()).toEqual(['info Persistent storage unsupported']);
  });

  it('swallows a rejected request', async () => {
    vi.stubGlobal('navigator', { storage: { persist: vi.fn().mockRejectedValue(new Error('no')) } });
    await expect(requestPersistentStorage()).resolves.toBeUndefined();
  });
});
