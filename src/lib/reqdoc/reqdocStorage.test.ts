import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REQDOC_KEY_V1 } from '../storageSchema';
import { createDiagram, listDiagrams, markTabStale, resetPageState, scopedKey, setActiveDiagramId } from '../workspace';
import { assignIds, emptyRegistry } from './ids';
import {
  MAX_REQDOC_AI_ITEMS,
  MAX_REQDOC_CHARS,
  MAX_REQDOC_NOTE_ELEMENTS,
  MAX_REQDOC_TEXT_CHARS,
  emptyReqdoc,
  importedReqdocOf,
  isReqdocEmpty,
  type ReqdocState,
} from './reqdocRecord';
import { clearReqdoc, isReqdocWriteBlocked, loadReqdoc, saveReqdoc } from './reqdocStorage';

const key = () => scopedKey(REQDOC_KEY_V1);
const stored = () => JSON.parse(localStorage.getItem(key()) as string);

const sample = (): ReqdocState => ({
  registry: assignIds(emptyRegistry(), 'FR', ['Task_1', 'Task_2']).registry,
  sections: {
    summary: { override: { text: 'Edited', baseHash: 'h1' } },
    goals: { ai: { items: [{ text: 'Cut waiting', refs: ['Task_1'], status: 'confirm' }], baseHash: 'h2' } },
    rules: { enabled: false },
  },
  meta: { template: 'srs', lang: 'id', title: 'Leave', author: 'Dee' },
});

beforeEach(() => {
  localStorage.clear();
  resetPageState();
});
afterEach(() => vi.restoreAllMocks());

describe('save and load', () => {
  it('loads an empty state from an empty store', () => {
    expect(loadReqdoc()).toEqual(emptyReqdoc());
    expect(isReqdocEmpty(loadReqdoc())).toBe(true);
  });

  it('round-trips as a v1 record, registry included', () => {
    expect(saveReqdoc(sample())).toBe(true);
    expect(loadReqdoc()).toEqual(sample());
    expect(stored()).toMatchObject({ version: 1, registry: { issued: { 'FR:Task_1': 1, 'FR:Task_2': 2 }, next: { FR: 2 } } });
    expect(typeof stored().savedAt).toBe('string');
  });

  it('keeps documents of other diagrams apart', () => {
    saveReqdoc(sample());
    const other = createDiagram('Other');
    setActiveDiagramId(other.id);
    resetPageState();
    expect(loadReqdoc()).toEqual(emptyReqdoc());
    expect(localStorage.getItem(scopedKey(REQDOC_KEY_V1, 'default'))).not.toBeNull();
  });

  it('touches the diagram on save', () => {
    const before = listDiagrams()[0].updatedAt;
    saveReqdoc(sample());
    expect(listDiagrams()[0].updatedAt).not.toBe(before);
  });

  it('clears the record', () => {
    saveReqdoc(sample());
    clearReqdoc();
    expect(localStorage.getItem(key())).toBeNull();
  });
});

describe('guards', () => {
  it('shows nothing and writes nothing for a record from a newer build', () => {
    const raw = JSON.stringify({ version: 2, registry: {}, sections: { summary: { override: { text: 'x', baseHash: 'h' } } } });
    localStorage.setItem(key(), raw);
    expect(isReqdocWriteBlocked()).toBe(true);
    expect(loadReqdoc()).toEqual(emptyReqdoc());
    expect(saveReqdoc(sample())).toBe(false);
    clearReqdoc();
    expect(localStorage.getItem(key())).toBe(raw);
  });

  it('treats a newer key version of the same diagram as a newer build', () => {
    localStorage.setItem('bpmn-studio.reqdoc.v2', '{}');
    expect(isReqdocWriteBlocked()).toBe(true);
    expect(saveReqdoc(sample())).toBe(false);
    // Another diagram's scope is not affected.
    localStorage.clear();
    localStorage.setItem('bpmn-studio.reqdoc.v2@other', '{}');
    expect(isReqdocWriteBlocked()).toBe(false);
  });

  it('refuses writes on a stale tab', () => {
    saveReqdoc(sample());
    markTabStale();
    const next = { ...sample(), meta: { title: 'Changed' } };
    expect(saveReqdoc(next)).toBe(false);
    clearReqdoc();
    expect(loadReqdoc().meta.title).toBe('Leave');
  });

  it('returns false when the store refuses the write, and keeps the stored record', () => {
    saveReqdoc(sample());
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(saveReqdoc({ ...sample(), meta: { title: 'Changed' } })).toBe(false);
    vi.restoreAllMocks();
    expect(loadReqdoc().meta.title).toBe('Leave');
  });

  it('refuses a record over the size cap and keeps the stored one', () => {
    saveReqdoc(sample());
    const issued = Object.fromEntries(Array.from({ length: 80_000 }, (_, i) => [`FR:t${i}`, i + 1]));
    expect(saveReqdoc({ ...sample(), registry: { issued, next: { FR: 80_000 } } })).toBe(false);
    expect(loadReqdoc()).toEqual(sample());
    expect(MAX_REQDOC_CHARS).toBe(1_000_000);
  });

  it('reads an unreadable or unversioned record as empty without touching it', () => {
    for (const raw of ['not json', '{"registry":{}}', '{"version":0}', 'null']) {
      localStorage.setItem(key(), raw);
      expect(loadReqdoc()).toEqual(emptyReqdoc());
      expect(isReqdocWriteBlocked()).toBe(false);
    }
  });
});

describe('sanitising', () => {
  const put = (body: unknown) => localStorage.setItem(key(), JSON.stringify({ version: 1, ...(body as object) }));

  it('drops unknown section ids, malformed entries, over-long texts and bad hashes', () => {
    put({
      registry: { issued: { 'FR:a': 3, 'ZZ:b': 1, 'FR:c': -1 }, next: {} },
      sections: {
        nope: { override: { text: 'x', baseHash: 'h' } },
        summary: { override: { text: 'x'.repeat(MAX_REQDOC_TEXT_CHARS + 1), baseHash: 'h' } },
        goals: { override: { text: 'ok', baseHash: '' } },
        users: 'x',
        scope: { override: { text: 'kept', baseHash: 'h' }, enabled: 'yes' },
      },
      meta: { template: 'xx', lang: 'fr', title: 5, author: 'Dee' },
    });
    const state = loadReqdoc();
    expect(state.registry).toEqual({ issued: { 'FR:a': 3 }, next: { FR: 3 } });
    expect(state.sections).toEqual({ scope: { override: { text: 'kept', baseHash: 'h' } } });
    expect(state.meta).toEqual({ author: 'Dee' });
  });

  it('caps AI items and drops invalid ones', () => {
    const good = { text: 'a', refs: ['x', 7], status: 'ok' };
    put({
      sections: {
        goals: {
          ai: {
            baseHash: 'h',
            items: [...Array.from({ length: MAX_REQDOC_AI_ITEMS + 5 }, () => good), { text: '', refs: [], status: 'ok' }],
          },
        },
        users: { ai: { baseHash: 'h', items: [{ text: 'a', refs: [], status: 'maybe' }, null] } },
      },
    });
    const { sections } = loadReqdoc();
    expect(sections.goals?.ai?.items).toHaveLength(MAX_REQDOC_AI_ITEMS);
    expect(sections.goals?.ai?.items[0]).toEqual({ text: 'a', refs: ['x'], status: 'ok' });
    expect(sections.users).toBeUndefined();
  });
});

describe('importedReqdocOf', () => {
  const member = () => ({ version: 1, ...sample() });

  it('accepts a v1 member and returns the checked state', () => {
    expect(importedReqdocOf(member())).toEqual(sample());
  });

  it('drops a wrong version, an empty member, a non-object, and a member over the cap', () => {
    const issued = Object.fromEntries(Array.from({ length: 80_000 }, (_, i) => [`FR:t${i}`, i + 1]));
    expect(importedReqdocOf({ ...member(), version: 2 })).toBeNull();
    expect(importedReqdocOf({ version: 1, registry: {}, sections: {}, meta: {} })).toBeNull();
    expect(importedReqdocOf('x')).toBeNull();
    expect(importedReqdocOf(null)).toBeNull();
    expect(importedReqdocOf({ ...member(), registry: { issued, next: {} } })).toBeNull();
  });
});

describe('raci fills', () => {
  const withRaci = (): ReqdocState => ({ ...sample(), raci: { Task_1: { a: 'Manager', c: 'HR' } } });

  it('round-trips, and a backup member carries it', () => {
    expect(saveReqdoc(withRaci())).toBe(true);
    expect(loadReqdoc()).toEqual(withRaci());
    expect(stored().raci.Task_1.a).toBe('Manager');
    expect(importedReqdocOf({ version: 1, ...withRaci() })).toEqual(withRaci());
    expect(isReqdocEmpty({ ...emptyReqdoc(), raci: { T: { a: 'x' } } })).toBe(false);
  });

  it('writes none for a record without it, and drops bad input', () => {
    saveReqdoc(sample());
    expect(stored().raci).toBeUndefined();
    localStorage.setItem(
      key(),
      JSON.stringify({
        version: 1,
        raci: {
          T1: { a: 'ok', x: 'bogus', c: '  ', i: 4 },
          T2: { a: 'y'.repeat(MAX_REQDOC_TEXT_CHARS + 1) },
          T3: 'x',
        },
      })
    );
    expect(loadReqdoc().raci).toEqual({ T1: { a: 'ok' } });
  });
});

describe('analyst notes', () => {
  const withNotes = (): ReqdocState => ({
    ...sample(),
    notes: { Task_1: { input: 'order id', onFailure: 'retry twice' }, Task_2: { sla: '2 days' } },
    nfrValues: { 'nfr:performance': 'under 2 s' },
  });
  const put = (body: unknown) => localStorage.setItem(key(), JSON.stringify({ version: 1, ...(body as object) }));

  it('round-trips in the same v1 record', () => {
    expect(saveReqdoc(withNotes())).toBe(true);
    expect(loadReqdoc()).toEqual(withNotes());
    expect(stored().version).toBe(1);
    expect(stored().notes.Task_1.input).toBe('order id');
  });

  it('reads an older record without notes, and writes none for it', () => {
    saveReqdoc(sample());
    expect(stored().notes).toBeUndefined();
    expect(stored().nfrValues).toBeUndefined();
    expect(loadReqdoc().notes).toBeUndefined();
  });

  it('counts notes as content', () => {
    expect(isReqdocEmpty({ ...emptyReqdoc(), notes: { T: { sla: 'x' } } })).toBe(false);
    expect(isReqdocEmpty({ ...emptyReqdoc(), nfrValues: { 'nfr:security': 'x' } })).toBe(false);
  });

  it('survives a backup member', () => {
    expect(importedReqdocOf({ version: 1, ...withNotes() })).toEqual(withNotes());
  });

  it('refuses an oversize note and keeps the rest', () => {
    put({
      notes: {
        Task_1: { input: 'x'.repeat(MAX_REQDOC_TEXT_CHARS + 1), output: 'kept' },
        Task_2: { input: 'y'.repeat(MAX_REQDOC_TEXT_CHARS + 1) },
      },
      nfrValues: { 'nfr:security': 'z'.repeat(MAX_REQDOC_TEXT_CHARS + 1), 'nfr:safety': 'ok' },
    });
    const state = loadReqdoc();
    expect(state.notes).toEqual({ Task_1: { output: 'kept' } });
    expect(state.nfrValues).toEqual({ 'nfr:safety': 'ok' });
  });

  it('drops unknown fields, blank values, non-text values and keys that are not NFR sources', () => {
    put({
      notes: { Task_1: { bogus: 'x', sla: '  ', channel: 4, assignment: 'lead' }, Task_2: 'x', Task_3: {} },
      nfrValues: { 'nfr:security': 'ok', other: 'no', 'nfr:x': 7 },
    });
    const state = loadReqdoc();
    expect(state.notes).toEqual({ Task_1: { assignment: 'lead' } });
    expect(state.nfrValues).toEqual({ 'nfr:security': 'ok' });
  });

  it('caps the number of elements with notes', () => {
    const notes = Object.fromEntries(Array.from({ length: MAX_REQDOC_NOTE_ELEMENTS + 5 }, (_, i) => [`T${i}`, { sla: 'x' }]));
    put({ notes });
    expect(Object.keys(loadReqdoc().notes ?? {})).toHaveLength(MAX_REQDOC_NOTE_ELEMENTS);
  });
});
