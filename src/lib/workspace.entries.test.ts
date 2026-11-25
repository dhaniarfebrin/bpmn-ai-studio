import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setCurrentLocale } from '../i18n';
import { setStoragePort, type StoragePort } from './storagePort';
import { memoryStoragePort } from './testing/memoryStoragePort';
import {
  SCOPED_BASE_KEYS,
  WORKSPACE_ACTIVE_KEY,
  WORKSPACE_ENTRY_PREFIX,
  WORKSPACE_STORAGE_KEY,
  applyRemoteDiagram,
  createDiagram,
  deleteDiagram,
  duplicateDiagram,
  exportWorkspace,
  getActiveDiagramId,
  importWorkspace,
  listDiagrams,
  onDiagramEvent,
  renameDiagram,
  resetPageState,
  scopedKey,
  setActiveDiagramId,
  touchDiagram,
  workspaceEntryKey,
} from './workspace';

let port: ReturnType<typeof memoryStoragePort>;

beforeEach(() => {
  localStorage.clear();
  resetPageState();
  port = memoryStoragePort();
  setStoragePort(port);
});

afterEach(() => {
  setStoragePort(null);
  setCurrentLocale('en');
});

const seedEntry = (p: StoragePort, id: string, name: string, order: number, updatedAt = 'u') =>
  p.set(workspaceEntryKey(id), JSON.stringify({ version: 1, id, name, updatedAt, order }));
const seedLegacy = (p: StoragePort, activeId: string, diagrams: { id: string; name: string }[]) =>
  p.set(
    WORKSPACE_STORAGE_KEY,
    JSON.stringify({ version: 1, activeId, diagrams: diagrams.map((d) => ({ ...d, updatedAt: 'L' })) }),
  );
const names = () => listDiagrams().map((d) => d.name);
const entryKeys = (p: { data: Map<string, string> }) => [...p.data.keys()].filter((k) => k.startsWith(WORKSPACE_ENTRY_PREFIX));
const record = (p: { data: Map<string, string> }, id: string) => JSON.parse(p.data.get(workspaceEntryKey(id))!);

describe('workspace entry layout', () => {
  it('N1 empty port: default diagram, nothing written by reading', () => {
    expect(listDiagrams()).toEqual([{ id: 'default', name: 'Untitled diagram', updatedAt: new Date(0).toISOString() }]);
    expect(getActiveDiagramId()).toBe('default');
    expect(port.data.size).toBe(0);
  });

  it('N2 legacy only: listed as legacy, reading writes nothing', () => {
    seedLegacy(port, 'x', [{ id: 'default', name: 'D' }, { id: 'x', name: 'X' }]);
    const before = new Map(port.data);
    expect(names()).toEqual(['D', 'X']);
    expect(getActiveDiagramId()).toBe('x');
    expect(port.data).toEqual(before);
  });

  it('N3 first non-touch write converts a legacy store', () => {
    seedLegacy(port, 'x', [{ id: 'default', name: 'D' }, { id: 'x', name: 'X' }]);
    const created = createDiagram('B');
    expect(port.data.has(WORKSPACE_STORAGE_KEY)).toBe(false);
    expect(record(port, 'default').order).toBe(0);
    expect(record(port, 'x').order).toBe(1);
    expect(record(port, created.id).order).toBeGreaterThan(1);
    expect(JSON.parse(port.data.get(WORKSPACE_ACTIVE_KEY)!)).toEqual({ version: 1, id: 'x' });
    expect(listDiagrams()).toEqual([
      { id: 'default', name: 'D', updatedAt: 'L' },
      { id: 'x', name: 'X', updatedAt: 'L' },
      { id: created.id, name: 'B', updatedAt: created.updatedAt },
    ]);
  });

  it('N4 setActiveDiagramId on an empty port writes the default entry and the active record', () => {
    setActiveDiagramId('default');
    expect(record(port, 'default')).toEqual({ version: 1, id: 'default', name: 'Untitled diagram', updatedAt: new Date(0).toISOString(), order: 0 });
    expect(JSON.parse(port.data.get(WORKSPACE_ACTIVE_KEY)!)).toEqual({ version: 1, id: 'default' });
    expect(scopedKey('bpmn-studio.richGraph.v2', 'default')).toBe('bpmn-studio.richGraph.v2');
  });

  it('N5 sorts by order then id; a bad active pointer falls back to the first entry', () => {
    seedEntry(port, 'b', 'B', 1);
    seedEntry(port, 'a', 'A', 1);
    seedEntry(port, 'c', 'C', 0);
    expect(names()).toEqual(['C', 'A', 'B']);
    expect(getActiveDiagramId()).toBe('c');
    port.set(WORKSPACE_ACTIVE_KEY, JSON.stringify({ version: 1, id: 'gone' }));
    expect(getActiveDiagramId()).toBe('c');
    port.set(WORKSPACE_ACTIVE_KEY, JSON.stringify({ version: 1, id: 'b' }));
    expect(getActiveDiagramId()).toBe('b');
  });

  it('N6 skips invalid records and never overwrites an occupied key', () => {
    port.set(workspaceEntryKey('bad'), '{bad');
    port.set(workspaceEntryKey('v2'), JSON.stringify({ version: 2, id: 'v2', name: 'N', updatedAt: 'u', order: 0 }));
    port.set(workspaceEntryKey('mismatch'), JSON.stringify({ version: 1, id: 'other', name: 'N', updatedAt: 'u', order: 0 }));
    port.set(workspaceEntryKey('noorder'), JSON.stringify({ version: 1, id: 'noorder', name: 'N', updatedAt: 'u' }));
    seedLegacy(port, 'default', [{ id: 'default', name: 'D' }, { id: 'x', name: 'X' }]);
    expect(names()).toEqual(['D', 'X']);

    const v2 = JSON.stringify({ version: 2, id: 'default', name: 'N', updatedAt: 'u', order: 0 });
    port.data.clear();
    port.set(workspaceEntryKey('default'), v2);
    seedLegacy(port, 'default', [{ id: 'default', name: 'D' }, { id: 'x', name: 'X' }]);
    const b = createDiagram('B');
    expect(port.get(workspaceEntryKey('default'))).toBe(v2);
    renameDiagram('x', 'X2');
    expect(port.get(workspaceEntryKey('default'))).toBe(v2);
    expect(port.data.has(workspaceEntryKey('x'))).toBe(true);
    expect(port.data.has(workspaceEntryKey(b.id))).toBe(true);
    expect(port.data.has(WORKSPACE_STORAGE_KEY)).toBe(false);
    expect(names()).toEqual(['X2', 'B']);
  });

  it('N6 leaves a damaged active record alone', () => {
    seedEntry(port, 'default', 'D', 0);
    seedEntry(port, 'x', 'X', 1);
    port.set(WORKSPACE_ACTIVE_KEY, '{bad');
    setActiveDiagramId('x');
    expect(port.get(WORKSPACE_ACTIVE_KEY)).toBe('{bad');
  });

  it('N7 mixed: entries win, a touch writes only its own entry, a rename completes the conversion', () => {
    seedEntry(port, 'default', 'E', 0);
    seedLegacy(port, 'default', [{ id: 'default', name: 'L' }, { id: 'x', name: 'X' }]);
    expect(names()).toEqual(['E', 'X']);
    const legacyBefore = port.get(WORKSPACE_STORAGE_KEY);
    touchDiagram('default');
    expect(record(port, 'default').updatedAt).not.toBe('u');
    expect(port.get(WORKSPACE_STORAGE_KEY)).toBe(legacyBefore);
    expect(port.data.has(workspaceEntryKey('x'))).toBe(false);
    renameDiagram('x', 'X2');
    expect(record(port, 'x').name).toBe('X2');
    expect(port.data.has(WORKSPACE_STORAGE_KEY)).toBe(false);
  });

  it('N8 unknown ids write nothing; a touch on a legacy store writes only its own entry', () => {
    seedEntry(port, 'default', 'D', 0);
    const before = new Map(port.data);
    const events: unknown[] = [];
    const off = onDiagramEvent((e) => events.push(e));
    renameDiagram('nope', 'n');
    touchDiagram('nope');
    off();
    expect(new Map(port.data)).toEqual(before);
    expect(events).toEqual([{ kind: 'touch', id: 'nope' }]);

    port.data.clear();
    seedLegacy(port, 'default', [{ id: 'default', name: 'D' }, { id: 'x', name: 'X' }]);
    const legacy = port.get(WORKSPACE_STORAGE_KEY);
    touchDiagram('x');
    expect(entryKeys(port)).toEqual([workspaceEntryKey('x')]);
    expect(port.get(WORKSPACE_STORAGE_KEY)).toBe(legacy);
    expect(port.data.has(WORKSPACE_ACTIVE_KEY)).toBe(false);
  });

  it('N9 delete removes scoped keys and the entry, and moves the active id', () => {
    seedEntry(port, 'default', 'D', 0);
    seedEntry(port, 'x', 'X', 1);
    port.set(WORKSPACE_ACTIVE_KEY, JSON.stringify({ version: 1, id: 'x' }));
    for (const base of SCOPED_BASE_KEYS) port.set(scopedKey(base, 'x'), 'data');
    deleteDiagram('x');
    for (const base of SCOPED_BASE_KEYS) expect(port.data.has(scopedKey(base, 'x'))).toBe(false);
    expect(port.data.has(workspaceEntryKey('x'))).toBe(false);
    expect(getActiveDiagramId()).toBe('default');
    expect(JSON.parse(port.get(WORKSPACE_ACTIVE_KEY)!).id).toBe('default');
    expect(() => deleteDiagram('default')).toThrow('Cannot delete the last diagram');
    const before = new Map(port.data);
    deleteDiagram('nope');
    expect(new Map(port.data)).toEqual(before);
  });

  it('N10 delete on a legacy store converts the remaining entries', () => {
    seedLegacy(port, 'default', [{ id: 'default', name: 'D' }, { id: 'x', name: 'X' }, { id: 'y', name: 'Y' }]);
    deleteDiagram('x');
    expect(entryKeys(port).sort()).toEqual([workspaceEntryKey('default'), workspaceEntryKey('y')]);
    expect(port.data.has(WORKSPACE_STORAGE_KEY)).toBe(false);
  });

  it('N11 storage full', () => {
    setStoragePort(memoryStoragePort(1));
    expect(() => createDiagram('B')).toThrow('storage');
    expect(listDiagrams()).toHaveLength(1);

    const failing = (fails: (k: string) => boolean) => {
      const inner = memoryStoragePort();
      seedLegacy(inner, 'default', [{ id: 'default', name: 'D' }, { id: 'x', name: 'X' }]);
      setStoragePort({
        ...inner,
        set: (k, v) => {
          if (fails(k)) throw new DOMException('Quota exceeded', 'QuotaExceededError');
          inner.set(k, v);
        },
      });
      return inner;
    };
    const a = failing((k) => k === workspaceEntryKey('x'));
    expect(() => createDiagram('C')).toThrow('storage');
    expect(entryKeys(a)).toEqual([workspaceEntryKey('default')]);
    expect(names()).toEqual(['D', 'X']);

    const b = failing((k) => k === WORKSPACE_ACTIVE_KEY);
    expect(() => createDiagram('C')).toThrow('storage');
    expect(entryKeys(b)).toEqual([]);
    expect(names()).toEqual(['D', 'X']);
  });

  it('N12 export/import round trip on the port', () => {
    const graph = (name: string) => ({
      version: 1,
      description: name,
      meta: { createdAt: 't', updatedAt: 't', originalPrompt: 'p', editHistory: [] },
      process: { id: 'p1', name, kind: 'process' },
      elements: [],
      flows: [],
    });
    const chat = [{ role: 'user', display: 'hi', payload: 'hi' }];
    const second = createDiagram('Second');
    for (const [id, g] of [['default', graph('A')], [second.id, graph('B')]] as const) {
      port.set(scopedKey('bpmn-studio.richGraph.v2', id), JSON.stringify({ version: 2, savedAt: 't', graph: g }));
      port.set(scopedKey('bpmn-studio.chat.v1', id), JSON.stringify(chat));
    }
    const json = exportWorkspace();
    port.data.clear();
    expect(importWorkspace(json)).toEqual({ imported: 2, skipped: 0 });
    expect(names().filter((n) => n.endsWith('(imported)'))).toEqual(['Untitled diagram (imported)', 'Second (imported)']);
    const a = listDiagrams().find((d) => d.name.startsWith('Untitled diagram (imported)'))!;
    expect(JSON.parse(port.get(scopedKey('bpmn-studio.richGraph.v2', a.id))!).graph).toEqual(graph('A'));
    expect(JSON.parse(port.get(scopedKey('bpmn-studio.chat.v1', a.id))!)).toEqual(chat);
  });

  it('N13 a remote replace keeps the order; duplicate adds a copy', () => {
    const doc = (name: string) => ({ name, richGraph: null, chat: [{ role: 'user', display: 'h', payload: 'h' }] });
    const x = createDiagram('X');
    const orderBefore = record(port, x.id).order;
    applyRemoteDiagram(doc('Renamed'), x.id);
    expect(record(port, x.id).order).toBe(orderBefore);
    expect(record(port, x.id).name).toBe('Renamed');
    port.set(scopedKey('bpmn-studio.richGraph.v2', x.id), JSON.stringify({
      version: 2,
      savedAt: 't',
      graph: { version: 1, description: 'd', meta: { createdAt: 't', updatedAt: 't', originalPrompt: 'p', editHistory: [] }, process: { id: 'p1', name: 'n', kind: 'process' }, elements: [], flows: [] },
    }));
    const copy = duplicateDiagram(x.id);
    expect(copy?.name).toBe('Renamed (copy)');
    expect(names()).toContain('Renamed (copy)');
  });

  it('N14 the index keys are not diagram-scoped keys', () => {
    expect(SCOPED_BASE_KEYS).not.toContain(WORKSPACE_ACTIVE_KEY);
    expect(SCOPED_BASE_KEYS.some((k) => k.startsWith('bpmn-studio.workspaceEntry'))).toBe(false);
    expect(SCOPED_BASE_KEYS).toHaveLength(13);
  });

  it('N15 the localStorage adapter keeps the single legacy key', () => {
    setStoragePort(null);
    createDiagram('B');
    expect(localStorage.getItem(WORKSPACE_STORAGE_KEY)).not.toBeNull();
    const keys = Object.keys(localStorage);
    expect(keys.some((k) => k.startsWith(WORKSPACE_ENTRY_PREFIX) || k === WORKSPACE_ACTIVE_KEY)).toBe(false);
  });
});
