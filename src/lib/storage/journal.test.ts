import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  JOURNAL_KEY,
  JOURNAL_MAX_CHARS,
  clearJournal,
  journalKeyOf,
  journalTime,
  listJournalKeys,
  readJournal,
  tabIdOfJournalKey,
  writeJournal,
} from './journal';

beforeEach(() => {
  localStorage.clear();
});

describe('journal', () => {
  it('round-trips writes, including a removed key and an empty string', () => {
    const writes = [['a', '1'], ['b', null], ['c', '']] as const;
    expect(writeJournal(writes)).toBe(true);
    expect(readJournal()).toEqual(writes);
  });

  it('readJournal is [] when nothing is stored', () => {
    expect(readJournal()).toEqual([]);
  });

  it('readJournal is [] for unreadable JSON, another version, or a malformed entry, and leaves the key in place', () => {
    for (const raw of [
      '{not json',
      JSON.stringify({ version: 2, writes: [['a', '1']] }),
      JSON.stringify({ version: 1, writes: [['a', 1]] }),
      JSON.stringify({ version: 1, writes: [['a']] }),
      JSON.stringify({ version: 1, writes: 'x' }),
    ]) {
      localStorage.setItem(JOURNAL_KEY, raw);
      expect(readJournal()).toEqual([]);
      expect(localStorage.getItem(JOURNAL_KEY)).toBe(raw);
    }
  });

  it('writeJournal over JOURNAL_MAX_CHARS returns false and keeps the previous journal', () => {
    writeJournal([['a', '1']]);
    expect(writeJournal([['big', 'x'.repeat(JOURNAL_MAX_CHARS)]])).toBe(false);
    expect(readJournal()).toEqual([['a', '1']]);
  });

  it('writeJournal returns false and keeps the previous journal when setItem throws', () => {
    writeJournal([['a', '1']]);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(writeJournal([['b', '2']])).toBe(false);
    vi.restoreAllMocks();
    expect(readJournal()).toEqual([['a', '1']]);
  });

  it('an empty list writes nothing and returns true', () => {
    expect(writeJournal([])).toBe(true);
    expect(localStorage.getItem(JOURNAL_KEY)).toBeNull();
  });

  it('clearJournal removes the key and never throws', () => {
    writeJournal([['a', '1']]);
    clearJournal();
    expect(localStorage.getItem(JOURNAL_KEY)).toBeNull();
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => clearJournal()).not.toThrow();
  });
});

describe('per-tab journal keys', () => {
  beforeEach(() => localStorage.clear());

  it('journalKeyOf and tabIdOfJournalKey invert each other', () => {
    expect(journalKeyOf('a')).toBe('bpmn-studio.journal.v1.a');
    expect(tabIdOfJournalKey(journalKeyOf('a'))).toBe('a');
  });

  it('the default key and other keys have no tab id', () => {
    expect(tabIdOfJournalKey(JOURNAL_KEY)).toBeNull();
    expect(tabIdOfJournalKey('x')).toBeNull();
  });

  it('a journal under one key is not read or cleared through another', () => {
    writeJournal([['a', '1']], journalKeyOf('a'));
    expect(readJournal(journalKeyOf('b'))).toEqual([]);
    expect(readJournal()).toEqual([]);
    clearJournal(journalKeyOf('b'));
    clearJournal();
    expect(readJournal(journalKeyOf('a'))).toEqual([['a', '1']]);
  });

  it('listJournalKeys returns the legacy and tab keys only', () => {
    writeJournal([['a', '1']]);
    writeJournal([['a', '1']], journalKeyOf('t'));
    localStorage.setItem('bpmn-studio.journal.v2', '{}');
    localStorage.setItem('bpmn-ai-storage', '{}');
    expect(listJournalKeys().sort()).toEqual([JOURNAL_KEY, journalKeyOf('t')].sort());
  });

  it('journalTime returns at, and an empty string for a missing or malformed record', () => {
    writeJournal([['a', '1']], journalKeyOf('t'));
    expect(journalTime(journalKeyOf('t'))).toBe(JSON.parse(localStorage.getItem(journalKeyOf('t'))!).at);
    expect(journalTime('missing')).toBe('');
    localStorage.setItem('bad', '{nope');
    expect(journalTime('bad')).toBe('');
  });
});
