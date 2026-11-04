import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetPageState, scopedKey } from './workspace';
import { loadLocation, saveLocation } from './workspaceLocation';

const KEY = 'bpmn-studio.location.v1';

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  resetPageState();
});
afterEach(() => vi.restoreAllMocks());

describe('workspace location', () => {
  it('round trips each workspace', () => {
    for (const rec of [
      { workspace: 'canvas' },
      { workspace: 'decisions' },
      { workspace: 'doc' },
      { workspace: 'forms', taskId: 't1', view: 'preview' },
      { workspace: 'forms', taskId: 't2' },
    ] as const) {
      saveLocation(rec);
      expect(loadLocation()).toEqual(rec);
    }
  });

  it('is scoped per diagram id', () => {
    saveLocation({ workspace: 'doc' });
    expect(sessionStorage.getItem(scopedKey(KEY, 'other'))).toBeNull();
    expect(sessionStorage.getItem(scopedKey(KEY))).not.toBeNull();
  });

  it('drops bad JSON, unknown workspaces and forms without a task', () => {
    const key = scopedKey(KEY);
    for (const raw of ['{nope', '5', 'null', '{"workspace":"x"}', '{"workspace":"forms"}', '{"workspace":"forms","taskId":""}']) {
      sessionStorage.setItem(key, raw);
      expect(loadLocation()).toBeNull();
    }
  });

  it('ignores a bad view and never throws when storage does', () => {
    sessionStorage.setItem(scopedKey(KEY), '{"workspace":"forms","taskId":"t","view":"x"}');
    expect(loadLocation()).toEqual({ workspace: 'forms', taskId: 't' });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(loadLocation()).toBeNull();
    expect(() => saveLocation({ workspace: 'doc' })).not.toThrow();
  });
});
