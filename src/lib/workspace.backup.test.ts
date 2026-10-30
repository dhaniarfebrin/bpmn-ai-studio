import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RichGraph } from './richGraphSchema';
import { saveRichGraph } from './richGraphStorage';
import { blackBoxGraph } from './testing/blackBoxGraph';
import {
  SCOPED_BASE_KEYS,
  createDiagram,
  exportWorkspace,
  importWorkspace,
  listDiagrams,
  resetPageState,
  scopedKey,
} from './workspace';
import { watchOtherTabs } from './tabSync';
import { setCurrentLocale, t } from '../i18n';

const V1 = 'bpmn-studio.richGraph.v1';
const V2 = 'bpmn-studio.richGraph.v2';
const plain = () => blackBoxGraph();
const withSlot = (): RichGraph => ({ ...plain(), target: 'c7' });
const backup = (version: number, graph: unknown) =>
  JSON.stringify({ app: 'bpmn-ai-studio', version, exportedAt: 'x', diagrams: [{ name: 'D', richGraph: graph, chat: [] }] });
const importedKey = (base: string) => scopedKey(base, listDiagrams().at(-1)!.id);

beforeEach(() => {
  localStorage.clear();
  resetPageState();
});
afterEach(() => setCurrentLocale('en'));

describe('backup version', () => {
  it('exports version 1 while no diagram uses a v2 slot, so an older app can import it', () => {
    saveRichGraph(plain());
    expect(JSON.parse(exportWorkspace()).version).toBe(1);
  });

  it('exports version 2 once a diagram uses a v2 slot, with the slot intact', () => {
    saveRichGraph(plain());
    saveRichGraph(withSlot());
    const exported = JSON.parse(exportWorkspace());
    expect(exported.version).toBe(2);
    expect(exported.diagrams[0].richGraph.target).toBe('c7');
  });

  it('exports a diagram that only exists under v1', () => {
    localStorage.setItem(V1, JSON.stringify({ version: 1, savedAt: 'a', graph: plain() }));
    expect(JSON.parse(exportWorkspace()).diagrams[0].richGraph).toEqual(plain());
  });

  it('refuses to export when a diagram was written by a newer build, instead of dropping it', () => {
    localStorage.setItem(V2, JSON.stringify({ version: 3, savedAt: 'a', graph: {} }));
    expect(() => exportWorkspace()).toThrow(t('storage.newerVersion'));
  });
});

describe('importWorkspace', () => {
  it('imports a v1 backup: v2 written and v1 mirrored', () => {
    expect(importWorkspace(backup(1, plain()))).toEqual({ imported: 1, skipped: 0 });
    expect(JSON.parse(localStorage.getItem(importedKey(V2))!).graph).toEqual(plain());
    expect(JSON.parse(localStorage.getItem(importedKey(V1))!).graph).toEqual(plain());
  });

  it('imports a v2 backup with slots: v2 only', () => {
    expect(importWorkspace(backup(2, withSlot()))).toEqual({ imported: 1, skipped: 0 });
    expect(JSON.parse(localStorage.getItem(importedKey(V2))!).graph.target).toBe('c7');
    expect(localStorage.getItem(importedKey(V1))).toBeNull();
  });

  it('round-trips export to import', () => {
    saveRichGraph(withSlot());
    const exported = exportWorkspace();
    localStorage.clear();
    resetPageState();
    importWorkspace(exported);
    expect(JSON.parse(localStorage.getItem(importedKey(V2))!).graph).toEqual(withSlot());
  });

  it('rejects a backup of a newer version with its own message, and writes nothing', () => {
    expect(() => importWorkspace(backup(3, plain()))).toThrow(t('workspace.backupNewer'));
    expect(listDiagrams()).toHaveLength(1);
    expect(localStorage.length).toBe(0);
  });

  it('still rejects what is not a backup', () => {
    expect(() => importWorkspace(backup(0, plain()))).toThrow(t('workspace.notBackup'));
    expect(() => importWorkspace('{"app":"other","version":1,"diagrams":[]}')).toThrow(t('workspace.notBackup'));
  });

  it('names the newer-version errors in Indonesian too', () => {
    setCurrentLocale('id');
    expect(() => importWorkspace(backup(3, plain()))).toThrow('versi app yang lebih baru');
  });
});

describe('multi-tab keys', () => {
  it('registers the v2 keys, after the v1 keys the backup code reads by position', () => {
    expect(SCOPED_BASE_KEYS.slice(0, 5)).toEqual([
      V1,
      'bpmn-studio.chat.v1',
      'bpmn-studio.graphSnapshots.v1',
      'bpmn-studio.canvasDraft.v1',
      'bpmn-studio.arranged.v1',
    ]);
    expect(SCOPED_BASE_KEYS).toContain(V2);
    expect(SCOPED_BASE_KEYS).toContain('bpmn-studio.graphSnapshots.v2');
  });

  it('marks the tab stale when another tab writes a v2 key of this diagram, not of another', () => {
    const entry = createDiagram('Other');
    const changed: string[] = [];
    const stop = watchOtherTabs(() => changed.push('x'));
    const fire = (key: string) => window.dispatchEvent(new StorageEvent('storage', { key }));
    fire(scopedKey('bpmn-studio.graphSnapshots.v2', entry.id));
    expect(changed).toHaveLength(0);
    fire(V2);
    fire('bpmn-studio.graphSnapshots.v2');
    expect(changed).toHaveLength(2);
    stop();
  });

  it('deleting a diagram removes its v2 keys too', async () => {
    const { deleteDiagram } = await import('./workspace');
    const entry = createDiagram('Gone');
    for (const base of SCOPED_BASE_KEYS) localStorage.setItem(scopedKey(base, entry.id), '1');
    deleteDiagram(entry.id);
    for (const base of SCOPED_BASE_KEYS) expect(localStorage.getItem(scopedKey(base, entry.id))).toBeNull();
  });
});
