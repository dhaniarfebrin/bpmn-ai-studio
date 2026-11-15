import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SCOPED_BASE_KEYS,
  applyRemoteDiagram,
  buildSyncPayload,
  WORKSPACE_STORAGE_KEY,
  createDiagram,
  deleteDiagram,
  duplicateDiagram,
  diagramFileName,
  exportWorkspace,
  getActiveDiagramId,
  importWorkspace,
  listDiagrams,
  renameDiagram,
  resetPageState,
  scopedKey,
  setActiveDiagramId,
} from './workspace';
import { setCurrentLocale, t } from '../i18n';
import { getTemplate } from '@/features/chat/templates';

beforeEach(() => {
  localStorage.clear();
  resetPageState();
});

afterEach(() => setCurrentLocale('en'));

describe('workspace', () => {
  it('starts with one default diagram', () => {
    expect(listDiagrams()).toEqual([
      { id: 'default', name: 'Untitled diagram', updatedAt: expect.any(String) },
    ]);
    expect(getActiveDiagramId()).toBe('default');
  });

  it('throws and keeps the list when storage is full while creating', () => {
    const full = new DOMException('Quota exceeded', 'QuotaExceededError');
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw full; });
    expect(() => createDiagram('Second')).toThrow(t('errors.storageFull'));
    spy.mockRestore();
    expect(listDiagrams()).toHaveLength(1);
  });

  it('scopes keys by active diagram', () => {
    expect(scopedKey('k')).toBe('k');
    const { id } = createDiagram('Second');
    setActiveDiagramId(id);
    resetPageState(); // a diagram switch reloads the page
    expect(scopedKey('k')).toBe(`k@${id}`);
  });

  it('deleteDiagram removes all four scoped keys', () => {
    const { id } = createDiagram('Second');
    for (const base of SCOPED_BASE_KEYS) localStorage.setItem(scopedKey(base, id), 'x');
    deleteDiagram(id);
    for (const base of SCOPED_BASE_KEYS) expect(localStorage.getItem(scopedKey(base, id))).toBeNull();
    expect(listDiagrams().map((d) => d.id)).toEqual(['default']);
  });

  it('deleting the active diagram activates the first remaining one', () => {
    const { id } = createDiagram('Second');
    setActiveDiagramId(id);
    deleteDiagram(id);
    expect(getActiveDiagramId()).toBe('default');
  });

  it('refuses to delete the last diagram', () => {
    expect(() => deleteDiagram('default')).toThrow('Cannot delete the last diagram.');
  });

  it('slugs the active name for export file names', () => {
    renameDiagram('default', 'Cuti Karyawan!');
    expect(diagramFileName('bpmn')).toBe('cuti-karyawan.bpmn');
  });

  it('falls back to diagram when the slug is empty', () => {
    const { id } = createDiagram('日本語');
    setActiveDiagramId(id);
    resetPageState();
    expect(diagramFileName('svg')).toBe('diagram.svg');
  });

  it('falls back to the default diagram on corrupt workspace JSON', () => {
    localStorage.setItem(WORKSPACE_STORAGE_KEY, '{not json');
    expect(listDiagrams().map((d) => d.id)).toEqual(['default']);
    expect(getActiveDiagramId()).toBe('default');
  });

  it('falls back to the first diagram when activeId is unknown', () => {
    const { id } = createDiagram('Second');
    const state = JSON.parse(localStorage.getItem(WORKSPACE_STORAGE_KEY) as string);
    localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify({ ...state, activeId: 'gone' }));
    expect(getActiveDiagramId()).toBe('default');
    expect(listDiagrams().map((d) => d.id)).toContain(id);
  });

  it('deleting @a does not remove the keys of @ab', () => {
    const a = createDiagram('A');
    const ab = createDiagram('AB');
    // Force the prefix-collision shape: ids "x" and "xb".
    const state = JSON.parse(localStorage.getItem(WORKSPACE_STORAGE_KEY) as string);
    state.diagrams = state.diagrams.map((d: { id: string }) =>
      d.id === a.id ? { ...d, id: 'x' } : d.id === ab.id ? { ...d, id: 'xb' } : d,
    );
    localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(state));
    for (const base of SCOPED_BASE_KEYS) {
      localStorage.setItem(scopedKey(base, 'x'), '1');
      localStorage.setItem(scopedKey(base, 'xb'), '1');
    }
    deleteDiagram('x');
    for (const base of SCOPED_BASE_KEYS) {
      expect(localStorage.getItem(scopedKey(base, 'x'))).toBeNull();
      expect(localStorage.getItem(scopedKey(base, 'xb'))).toBe('1');
    }
  });

  it('ignores deleting an unknown id', () => {
    localStorage.setItem('bpmn-studio.richGraph.v1', 'keep');
    expect(() => deleteDiagram('nope')).not.toThrow();
    expect(localStorage.getItem('bpmn-studio.richGraph.v1')).toBe('keep');
    expect(listDiagrams()).toHaveLength(1);
  });
});

describe('workspace backup', () => {
  const graph = (name: string) => ({
    version: 1,
    description: name,
    meta: { createdAt: 't', updatedAt: 't', originalPrompt: 'p', editHistory: [] },
    process: { id: 'p1', name, kind: 'process' },
    elements: [],
    flows: [],
  });
  const seed = (id: string, g: unknown, chat: unknown[]) => {
    localStorage.setItem(
      scopedKey('bpmn-studio.richGraph.v2', id),
      JSON.stringify({ version: 2, savedAt: 't', graph: g }),
    );
    localStorage.setItem(scopedKey('bpmn-studio.chat.v1', id), JSON.stringify(chat));
  };
  const chat = [{ role: 'user', display: 'hi', payload: 'hi' }];

  it('round-trips graph and chat under new ids with suffixed names', () => {
    const second = createDiagram('Second');
    seed('default', graph('A'), chat);
    seed(second.id, graph('B'), chat);
    const json = exportWorkspace();
    localStorage.clear();
    expect(importWorkspace(json)).toEqual({ imported: 2, skipped: 0 });
    const added = listDiagrams().filter((d) => d.name.endsWith('(imported)'));
    expect(added.map((d) => d.name).sort()).toEqual(['Second (imported)', 'Untitled diagram (imported)']);
    const a = added.find((d) => d.name.startsWith('Untitled'))!;
    expect(a.id).not.toBe('default');
    expect(JSON.parse(localStorage.getItem(scopedKey('bpmn-studio.richGraph.v2', a.id))!).graph).toEqual(graph('A'));
    expect(JSON.parse(localStorage.getItem(scopedKey('bpmn-studio.chat.v1', a.id))!)).toEqual(chat);
  });

  describe('canvas draft', () => {
    const draftKey = (id: string) => scopedKey('bpmn-studio.canvasDraft.v1', id);
    const seedDraft = (id: string, baseUpdatedAt: string, xml = '<xml>manual</xml>') =>
      localStorage.setItem(draftKey(id), JSON.stringify({ version: 1, baseUpdatedAt, savedAt: 't', xml }));
    const imported = () => listDiagrams().find((d) => d.name.endsWith('(imported)'))!;

    it('round-trips a draft that matches the saved graph revision', () => {
      seed('default', graph('A'), chat);
      seedDraft('default', 't');
      const json = exportWorkspace();
      localStorage.clear();
      expect(importWorkspace(json)).toEqual({ imported: 1, skipped: 0 });
      const stored = JSON.parse(localStorage.getItem(draftKey(imported().id))!);
      expect(stored).toMatchObject({ version: 1, baseUpdatedAt: 't', xml: '<xml>manual</xml>' });
    });

    it('leaves out a draft from an older graph revision', () => {
      seed('default', graph('A'), chat);
      seedDraft('default', 'older');
      expect(JSON.parse(exportWorkspace()).diagrams[0].canvasXml).toBeUndefined();
    });

    it('imports an old backup without a draft', () => {
      expect(importWorkspace(backup([entry(graph('A'), chat)]))).toEqual({ imported: 1, skipped: 0 });
      expect(localStorage.getItem(draftKey(imported().id))).toBeNull();
    });

    it('ignores a draft that is not a string or too large, and keeps the graph', () => {
      const big = { ...entry(graph('B'), chat), canvasXml: 'x'.repeat(2_000_001) };
      const json = backup([{ ...entry(graph('A'), chat), canvasXml: 42 }, big]);
      expect(importWorkspace(json)).toEqual({ imported: 2, skipped: 0 });
      for (const d of listDiagrams().filter((x) => x.name.endsWith('(imported)'))) {
        expect(localStorage.getItem(draftKey(d.id))).toBeNull();
      }
    });

    it('removes the draft key when storage runs out mid-entry', () => {
      const real = Storage.prototype.setItem;
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
        if (key.includes('canvasDraft')) throw new DOMException('Quota exceeded', 'QuotaExceededError');
        return real.call(this, key, value);
      });
      const json = backup([{ ...entry(graph('A'), chat), canvasXml: '<xml/>' }]);
      expect(() => importWorkspace(json)).toThrow();
      expect(listDiagrams()).toHaveLength(1);
      expect(Object.keys(localStorage).filter((k) => k.includes('@'))).toEqual([]);
    });
  });

  it('rejects a wrong app or version', () => {
    expect(() => importWorkspace('{"app":"x"}')).toThrow('Not a BPMN AI Studio backup.');
    expect(() => importWorkspace('nope')).toThrow('Not a BPMN AI Studio backup.');
  });

  const backup = (diagrams: unknown[]) =>
    JSON.stringify({ app: 'bpmn-ai-studio', version: 1, exportedAt: 't', diagrams });
  const entry = (g: unknown, c: unknown = [], name: unknown = 'N') => ({ name, richGraph: g, chat: c });

  afterEach(() => vi.restoreAllMocks());

  it('skips entries with an invalid graph and counts them', () => {
    const json = backup([entry(graph('A')), entry({ bad: true }), entry(graph('C'))]);
    expect(importWorkspace(json)).toEqual({ imported: 2, skipped: 1 });
  });

  it('leaves existing diagrams and their data untouched', () => {
    const before = createDiagram('Mine');
    seed(before.id, graph('Mine'), chat);
    const keys = SCOPED_BASE_KEYS.map((b) => scopedKey(b, before.id));
    const snapshot = keys.map((k) => localStorage.getItem(k));
    importWorkspace(backup([entry(graph('A'), chat)]));
    expect(keys.map((k) => localStorage.getItem(k))).toEqual(snapshot);
    expect(listDiagrams().map((d) => d.id)).toEqual(expect.arrayContaining(['default', before.id]));
    expect(listDiagrams()).toHaveLength(3);
  });

  it('filters malformed chat messages and caps at 50', () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ role: 'user', display: `m${i}`, payload: 'p' }));
    importWorkspace(backup([entry(graph('A'), [{ role: 'bot', display: 'x', payload: 'y' }, 5, null, ...many])]));
    const added = listDiagrams().find((d) => d.name.endsWith('(imported)'))!;
    const stored = JSON.parse(localStorage.getItem(scopedKey('bpmn-studio.chat.v1', added.id))!);
    expect(stored).toHaveLength(50);
    expect(stored[0].display).toBe('m10');
  });

  it('skips null and primitive items', () => {
    expect(importWorkspace(backup([null, 7, 'x', entry(graph('A'))]))).toEqual({ imported: 1, skipped: 3 });
  });

  it('keeps chat of an entry with a null graph, skips one with nothing', () => {
    expect(importWorkspace(backup([entry(null, chat), entry(null, [])]))).toEqual({ imported: 1, skipped: 1 });
    const added = listDiagrams().find((d) => d.name.endsWith('(imported)'))!;
    expect(localStorage.getItem(scopedKey('bpmn-studio.richGraph.v2', added.id))).toBeNull();
    expect(JSON.parse(localStorage.getItem(scopedKey('bpmn-studio.chat.v1', added.id))!)).toEqual(chat);
  });

  it('caps long names and falls back for empty ones', () => {
    importWorkspace(backup([entry(graph('A'), [], 'x'.repeat(200)), entry(graph('B'), [], '  ')]));
    const names = listDiagrams().map((d) => d.name);
    expect(names).toContain(`${'x'.repeat(80)} (imported)`);
    expect(names).toContain('Untitled diagram (imported)');
  });

  it('leaves no orphans and reports when storage fills up mid-import', () => {
    const original = Storage.prototype.setItem;
    let calls = 0;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (++calls > 4) throw new Error('QuotaExceededError');
      original.call(this, k, v);
    });
    // Per diagram: graph, chat, workspace index. The 2nd diagram fails on its chat write.
    expect(() => importWorkspace(backup([entry(graph('A')), entry(graph('B')), entry(graph('C'))]))).toThrow(
      'Browser storage is full. Imported 1 diagrams before running out of space.',
    );
    vi.restoreAllMocks();
    const ids = listDiagrams().map((d) => d.id);
    expect(ids).toHaveLength(2);
    const keys = Object.keys(localStorage).filter((k) => k.includes('@'));
    for (const k of keys) expect(ids).toContain(k.split('@')[1]);
  });

  it('never puts settings or the API key in a backup', () => {
    localStorage.setItem('bpmn-ai-storage', JSON.stringify({ state: { apiKey: 'sk-secret' }, version: 0 }));
    seed('default', graph('A'), chat);
    const json = exportWorkspace();
    expect(json).not.toContain('sk-secret');
    expect(json).not.toContain('bpmn-ai-storage');
  });
});

describe('workspace default name', () => {
  it('follows the locale when the name is created, and stays as stored afterwards', () => {
    setCurrentLocale('id');
    expect(listDiagrams()[0].name).toBe('Diagram tanpa judul');
    const entry = createDiagram('');
    expect(entry.name).toBe('Diagram tanpa judul');
    setCurrentLocale('en');
    expect(listDiagrams().find((d) => d.id === entry.id)?.name).toBe('Diagram tanpa judul');
  });

  it('localizes the backup error', () => {
    setCurrentLocale('id');
    expect(() => importWorkspace('nope')).toThrow('Ini bukan file cadangan BPMN AI Studio.');
  });
});

describe('duplicateDiagram', () => {
  it('copies the content under "<name> (copy)"', () => {
    const source = applyRemoteDiagram({ name: 'Leave', richGraph: getTemplate('leave-request', 'en') })!;
    const copy = duplicateDiagram(source.id)!;
    expect(copy.id).not.toBe(source.id);
    expect(copy.name).toBe('Leave (copy)');
    expect(buildSyncPayload(copy.id)?.richGraph).toEqual(buildSyncPayload(source.id)?.richGraph);
  });

  it('copies an empty diagram as an empty one, and returns null for an unknown id', () => {
    expect(duplicateDiagram('default')?.name).toBe('Untitled diagram (copy)');
    expect(duplicateDiagram('nope')).toBeNull();
  });
});
