import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
  it('always exports version 2, with or without a v2 slot', () => {
    saveRichGraph(plain());
    expect(JSON.parse(exportWorkspace()).version).toBe(2);
    saveRichGraph(withSlot());
    const exported = JSON.parse(exportWorkspace());
    expect(exported.version).toBe(2);
    expect(exported.diagrams[0].richGraph.target).toBe('c7');
  });

  it('exports a diagram whose v1 record was not migrated yet', () => {
    localStorage.setItem(V1, JSON.stringify({ version: 1, savedAt: 'a', graph: plain() }));
    expect(JSON.parse(exportWorkspace()).diagrams[0].richGraph).toEqual(plain());
  });

  it('refuses to export when a diagram was written by a newer build, instead of dropping it', () => {
    localStorage.setItem(V2, JSON.stringify({ version: 3, savedAt: 'a', graph: {} }));
    expect(() => exportWorkspace()).toThrow(t('storage.newerVersion'));
  });
});

describe('importWorkspace', () => {
  it('imports a v1 backup into v2 only', () => {
    expect(importWorkspace(backup(1, plain()))).toEqual({ imported: 1, skipped: 0 });
    expect(JSON.parse(localStorage.getItem(importedKey(V2))!).graph).toEqual(plain());
    expect(localStorage.getItem(importedKey(V1))).toBeNull();
  });

  it('imports a v2 backup with slots into v2 only', () => {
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

const DMN = 'bpmn-studio.dmn.v1';
const dmnXml = '<definitions id="Defs_1" xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/"><decision id="d1"/></definitions>';
const dmnBackup = (member: unknown, richGraph: unknown = null, chat: unknown[] = []) =>
  JSON.stringify({ app: 'bpmn-ai-studio', version: 2, exportedAt: 'x', diagrams: [{ name: 'D', richGraph, chat, dmn: member }] });
const storedDmn = () => JSON.parse(localStorage.getItem(importedKey(DMN))!);

describe('backup with decisions', () => {
  it('exports the DMN record as a v1 member, with its target, and omits it when there is none', () => {
    saveRichGraph(plain());
    expect(JSON.parse(exportWorkspace()).version).toBe(2);
    expect(JSON.parse(exportWorkspace()).diagrams[0].dmn).toBeUndefined();
    localStorage.setItem(DMN, JSON.stringify({ version: 1, savedAt: 'a', xml: dmnXml, target: 'c8' }));
    const exported = JSON.parse(exportWorkspace());
    expect(exported.version).toBe(2);
    expect(exported.diagrams[0].dmn).toEqual({ version: 1, xml: dmnXml, target: 'c8' });
  });

  it('round-trips a decisions-only diagram (no process, no chat) with its own target', () => {
    localStorage.setItem(DMN, JSON.stringify({ version: 1, savedAt: 'a', xml: dmnXml, target: 'c7' }));
    const exported = exportWorkspace();
    localStorage.clear();
    resetPageState();
    expect(importWorkspace(exported)).toEqual({ imported: 1, skipped: 0 });
    expect(storedDmn()).toMatchObject({ version: 1, xml: dmnXml, target: 'c7' });
  });

  it('round-trips a diagram with a process and decisions; the process target wins', () => {
    saveRichGraph(withSlot());
    localStorage.setItem(DMN, JSON.stringify({ version: 1, savedAt: 'a', xml: dmnXml, target: 'c8' }));
    const exported = exportWorkspace();
    localStorage.clear();
    resetPageState();
    importWorkspace(exported);
    expect(JSON.parse(localStorage.getItem(importedKey(V2))!).graph).toEqual(withSlot());
    expect(storedDmn()).toMatchObject({ xml: dmnXml, target: 'c7' });
  });

  it('imports an older-shaped member without a target as none', () => {
    expect(importWorkspace(dmnBackup({ version: 1, xml: dmnXml }))).toEqual({ imported: 1, skipped: 0 });
    expect(storedDmn().target).toBe('none');
  });

  it('keeps the graph and drops an unusable member (wrong version, not a DMN document, over the cap)', () => {
    const big = `<definitions>${'x'.repeat(2_000_000)}</definitions>`;
    for (const member of [{ version: 2, xml: dmnXml }, { version: 1, xml: '<bpmn/>' }, { version: 1, xml: big }, 'x']) {
      expect(importWorkspace(dmnBackup(member, plain()))).toEqual({ imported: 1, skipped: 0 });
      expect(localStorage.getItem(importedKey(DMN))).toBeNull();
    }
  });

  it('skips an entry with an unusable member and nothing else', () => {
    expect(importWorkspace(dmnBackup({ version: 1, xml: '<bpmn/>' }))).toEqual({ imported: 0, skipped: 1 });
    expect(listDiagrams()).toHaveLength(1);
  });

  it('refuses to export when the decisions were written by a newer build', () => {
    localStorage.setItem(DMN, JSON.stringify({ version: 2, xml: dmnXml, target: 'c7' }));
    expect(() => exportWorkspace()).toThrow(t('storage.newerVersion'));
  });

  it('registers the DMN keys after the existing ones and removes them with the diagram', async () => {
    expect(SCOPED_BASE_KEYS.slice(-4, -2)).toEqual([DMN, 'bpmn-studio.dmnSnapshots.v1']);
    const { deleteDiagram } = await import('./workspace');
    const entry = createDiagram('Gone');
    localStorage.setItem(scopedKey(DMN, entry.id), '1');
    localStorage.setItem(scopedKey('bpmn-studio.dmnSnapshots.v1', entry.id), '1');
    deleteDiagram(entry.id);
    expect(localStorage.getItem(scopedKey(DMN, entry.id))).toBeNull();
    expect(localStorage.getItem(scopedKey('bpmn-studio.dmnSnapshots.v1', entry.id))).toBeNull();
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

const REQDOC = 'bpmn-studio.reqdoc.v1';
const reqdocMember = () => ({
  version: 1,
  registry: { issued: { 'FR:Task_1': 1 }, next: { FR: 1 } },
  sections: { summary: { override: { text: 'Mine', baseHash: 'abc' } } },
  meta: { author: 'Dee' },
});
const reqdocBackup = (member: unknown, richGraph: unknown = null) =>
  JSON.stringify({ app: 'bpmn-ai-studio', version: 2, exportedAt: 'x', diagrams: [{ name: 'D', richGraph, chat: [], reqdoc: member }] });
const storedReqdoc = () => JSON.parse(localStorage.getItem(importedKey(REQDOC))!);

describe('backup with the requirements document', () => {
  it('exports the record as a v1 member and omits it when there is none or it is empty', () => {
    saveRichGraph(plain());
    expect(JSON.parse(exportWorkspace()).diagrams[0].reqdoc).toBeUndefined();
    localStorage.setItem(REQDOC, JSON.stringify({ version: 1, savedAt: 'a', registry: {}, sections: {}, meta: {} }));
    expect(JSON.parse(exportWorkspace()).diagrams[0].reqdoc).toBeUndefined();
    localStorage.setItem(REQDOC, JSON.stringify({ savedAt: 'a', ...reqdocMember() }));
    expect(JSON.parse(exportWorkspace()).diagrams[0].reqdoc).toEqual(reqdocMember());
  });

  it('round-trips through export and import', () => {
    saveRichGraph(plain());
    localStorage.setItem(REQDOC, JSON.stringify({ savedAt: 'a', ...reqdocMember() }));
    expect(importWorkspace(exportWorkspace())).toEqual({ imported: 1, skipped: 0 });
    expect(storedReqdoc()).toMatchObject(reqdocMember());
  });

  it('imports a diagram that has only the requirements document', () => {
    expect(importWorkspace(reqdocBackup(reqdocMember()))).toEqual({ imported: 1, skipped: 0 });
    expect(storedReqdoc().meta).toEqual({ author: 'Dee' });
  });

  it('keeps the graph and drops an unusable member (wrong version, empty, over the size cap, not an object)', () => {
    const bigAll = {
      ...reqdocMember(),
      registry: { issued: Object.fromEntries(Array.from({ length: 80_000 }, (_, i) => [`FR:t${i}`, i + 1])), next: {} },
    };
    expect(JSON.stringify(bigAll).length).toBeGreaterThan(1_000_000);
    for (const member of [{ ...reqdocMember(), version: 2 }, { version: 1 }, bigAll, 'x']) {
      expect(importWorkspace(reqdocBackup(member, plain()))).toEqual({ imported: 1, skipped: 0 });
      expect(localStorage.getItem(importedKey(REQDOC))).toBeNull();
    }
  });

  it('skips an entry with nothing but an unusable requirements member', () => {
    expect(importWorkspace(reqdocBackup({ version: 2 }))).toEqual({ imported: 0, skipped: 1 });
  });

  it('refuses to export when the document was written by a newer build', () => {
    localStorage.setItem(REQDOC, JSON.stringify({ version: 2 }));
    expect(() => exportWorkspace()).toThrow(t('storage.newerVersion'));
  });

  it('registers the key after the older ones (append only) and removes it with the diagram', async () => {
    expect(SCOPED_BASE_KEYS.indexOf(REQDOC)).toBe(11);
    const { deleteDiagram } = await import('./workspace');
    const entry = createDiagram('Gone');
    localStorage.setItem(scopedKey(REQDOC, entry.id), '1');
    deleteDiagram(entry.id);
    expect(localStorage.getItem(scopedKey(REQDOC, entry.id))).toBeNull();
  });

  it('rolls back the requirements key when the import runs out of storage', () => {
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key.startsWith('bpmn-studio.workspace')) throw new Error('quota');
      real.call(this, key, value);
    });
    expect(() => importWorkspace(reqdocBackup(reqdocMember()))).toThrow();
    expect(Object.keys(localStorage).filter((k) => k.startsWith(REQDOC + '@'))).toEqual([]);
    vi.restoreAllMocks();
  });
});
