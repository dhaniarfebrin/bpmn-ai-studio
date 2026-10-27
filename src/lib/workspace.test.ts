import { beforeEach, describe, expect, it } from 'vitest';
import {
  SCOPED_BASE_KEYS,
  WORKSPACE_STORAGE_KEY,
  createDiagram,
  deleteDiagram,
  diagramFileName,
  exportWorkspace,
  getActiveDiagramId,
  importWorkspace,
  listDiagrams,
  renameDiagram,
  scopedKey,
  setActiveDiagramId,
} from './workspace';

beforeEach(() => {
  localStorage.clear();
});

describe('workspace', () => {
  it('starts with one default diagram', () => {
    expect(listDiagrams()).toEqual([
      { id: 'default', name: 'Untitled diagram', updatedAt: expect.any(String) },
    ]);
    expect(getActiveDiagramId()).toBe('default');
  });

  it('scopes keys by active diagram', () => {
    expect(scopedKey('k')).toBe('k');
    const { id } = createDiagram('Second');
    setActiveDiagramId(id);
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
      scopedKey('bpmn-studio.richGraph.v1', id),
      JSON.stringify({ version: 1, savedAt: 't', graph: g }),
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
    expect(importWorkspace(json)).toBe(2);
    const added = listDiagrams().filter((d) => d.name.endsWith('(imported)'));
    expect(added.map((d) => d.name).sort()).toEqual(['Second (imported)', 'Untitled diagram (imported)']);
    const a = added.find((d) => d.name.startsWith('Untitled'))!;
    expect(a.id).not.toBe('default');
    expect(JSON.parse(localStorage.getItem(scopedKey('bpmn-studio.richGraph.v1', a.id))!).graph).toEqual(graph('A'));
    expect(JSON.parse(localStorage.getItem(scopedKey('bpmn-studio.chat.v1', a.id))!)).toEqual(chat);
  });

  it('rejects a wrong app or version', () => {
    expect(() => importWorkspace('{"app":"x"}')).toThrow('Not a BPMN AI Studio backup.');
    expect(() => importWorkspace('nope')).toThrow('Not a BPMN AI Studio backup.');
  });

  it('skips entries with an invalid graph', () => {
    const entry = (g: unknown) => ({ name: 'N', richGraph: g, chat: [] });
    const json = JSON.stringify({
      app: 'bpmn-ai-studio',
      version: 1,
      exportedAt: 't',
      diagrams: [entry(graph('A')), entry({ bad: true }), entry(graph('C'))],
    });
    expect(importWorkspace(json)).toBe(2);
  });
});
