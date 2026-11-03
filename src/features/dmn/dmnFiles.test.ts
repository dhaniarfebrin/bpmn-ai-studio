import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadBlob } from '@/lib/download';
import { emptyDefinitions, parseDmn, serializeDmn, type DmnElement } from '@/lib/dmn/dmnModdle';
import { MAX_DMN_XML_CHARS } from '@/lib/dmn/dmnRecord';
import { loadDmn, pushDmnSnapshot, saveDmn } from '@/lib/dmn/dmnStorage';
import { resetPageState } from '@/lib/workspace';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n';
import {
  addDecisionTable,
  confirmPendingImport,
  exportDmn,
  importDmnText,
  newDecisionTable,
  undoAiChange,
  deleteAllDecisions,
} from './dmnFiles';
import { countDecisions, useDmnStore } from './dmnStore';

vi.mock('@/lib/download', () => ({ downloadBlob: vi.fn() }));

const fixture = (file: string) => readFileSync(path.resolve(__dirname, '../../lib/fixtures', file), 'utf8');
const FULL = fixture('dmn/full.dmn');
const C7 = fixture('dmn/c7.dmn');
const DMN11 = fixture('camunda/dmn/dinner-decisions.dmn');

beforeEach(() => {
  localStorage.clear();
  resetPageState();
  useAppStore.setState({ richGraph: null, locale: 'en' });
  useDmnStore.setState(useDmnStore.getInitialState());
});
afterEach(() => vi.restoreAllMocks());

const notice = () => useDmnStore.getState().notice;
const idsOf = (xml: string) => [...xml.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);

describe('addDecisionTable', () => {
  it('adds a table with one input, one output and one empty rule, and a shape right of the others', async () => {
    type Bounds = { x: number; y: number; width: number; height: number };
    const boundsOf = (definitions: DmnElement): Bounds[] =>
      (definitions.dmnDI as { diagrams: { diagramElements: (DmnElement & { bounds?: Bounds })[] }[] }).diagrams[0].diagramElements
        .filter((el) => el.$type === 'dmndi:DMNShape')
        .map((el) => ({ ...el.bounds! }));
    const { definitions } = await parseDmn(FULL, 'none');
    const before = boundsOf(definitions).map(({ x, y, width, height }) => ({ x, y, width, height }));
    const right = Math.max(...before.map((b) => b.x + b.width));

    const id = addDecisionTable(definitions, 'New one', new Set(idsOf(FULL)));
    const xml = await serializeDmn(definitions);
    const again = await parseDmn(xml, 'none');
    expect(again.warnings).toEqual([]);
    expect(countDecisions(xml)).toBe(countDecisions(FULL) + 1);

    const decision = (again.definitions.drgElement as DmnElement[]).find((d) => d.id === id) as DmnElement;
    const table = decision.decisionLogic as DmnElement;
    expect([decision.name, (table.input as unknown[]).length, (table.output as unknown[]).length, (table.rule as unknown[]).length]).toEqual(['New one', 1, 1, 1]);

    const after = boundsOf(again.definitions).map(({ x, y, width, height }) => ({ x, y, width, height }));
    expect(after).toHaveLength(before.length + 1);
    expect(after.slice(0, before.length)).toEqual(before);
    expect(after.at(-1)!.x).toBeGreaterThanOrEqual(right);
  });

  it('keeps every id of the document unique', async () => {
    const { definitions } = await parseDmn(FULL, 'none');
    addDecisionTable(definitions, 'One', new Set(idsOf(FULL)));
    const ids = idsOf(await serializeDmn(definitions));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('adds no shape to a document without a diagram', async () => {
    const definitions = emptyDefinitions('none', 'Empty');
    addDecisionTable(definitions, 'One', new Set());
    expect(await serializeDmn(definitions)).not.toContain('DMNShape');
  });
});

describe('newDecisionTable', () => {
  it('starts the decisions of a diagram that has none, opens the workspace and the table', async () => {
    await newDecisionTable();
    const state = useDmnStore.getState();
    expect(state.workspaceOpen).toBe(true);
    expect(state.count).toBe(1);
    expect(loadDmn()).toMatchObject({ target: 'none' });
    expect(state.focusId).toMatch(/^Decision_/);
    expect(loadDmn()?.xml).toContain(`name="${t('dmn.newDecision.name', { n: 1 })}"`);
  });

  it('adds to the decisions that are there, named after the next number', async () => {
    saveDmn(FULL, 'none');
    await newDecisionTable();
    expect(countDecisions(loadDmn()?.xml)).toBe(3);
    expect(loadDmn()?.xml).toContain(`name="${t('dmn.newDecision.name', { n: 3 })}"`);
  });

  it('returns the new id, takes a name, and stays closed when asked to', async () => {
    const id = await newDecisionTable({ name: ' Check risk ', open: false });
    expect(id).toMatch(/^Decision_/);
    expect(useDmnStore.getState().workspaceOpen).toBe(false);
    expect(useDmnStore.getState().focusId).toBe(id);
    expect(loadDmn()?.xml).toContain('name="Check risk"');
  });

  it('returns null and says so when the decisions cannot be saved', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(await newDecisionTable({ open: false })).toBeNull();
    expect(notice()?.tone).toBe('error');
  });

  it('gives a new decision the history time to live of Camunda 7', async () => {
    saveDmn(C7, 'c7');
    await newDecisionTable();
    const xml = loadDmn()!.xml;
    const { definitions } = await parseDmn(xml, 'c7');
    const decisions = (definitions.drgElement as DmnElement[]).filter((d) => d.$type === 'dmn:Decision');
    expect(decisions.length).toBeGreaterThan(1);
    for (const decision of decisions) expect(decision.get('camunda:historyTimeToLive'), decision.id).toBeTruthy();
  });
});

describe('importDmnText', () => {
  it('refuses text that is not DMN, and a file that is too large', async () => {
    await importDmnText('<bpmn/>', 'a.dmn');
    expect(notice()).toMatchObject({ tone: 'error', text: t('dmn.import.notDmn') });
    await importDmnText(`<definitions>${'x'.repeat(MAX_DMN_XML_CHARS)}</definitions>`, 'big.dmn');
    expect(notice()).toMatchObject({ tone: 'error', text: t('dmn.import.tooLarge') });
    expect(loadDmn()).toBeNull();
  });

  it('says so when the XML cannot be parsed', async () => {
    await importDmnText('<definitions xmlns="http://example.org"><oops></definitions>', 'bad.dmn');
    expect(notice()).toMatchObject({ tone: 'error', text: t('dmn.import.unreadable') });
    expect(loadDmn()).toBeNull();
  });

  it('stores the decisions of a diagram that has none, and opens the workspace', async () => {
    await importDmnText(FULL, 'full.dmn');
    expect(useDmnStore.getState()).toMatchObject({ workspaceOpen: true, pendingImport: null, count: 2 });
    expect(loadDmn()).toMatchObject({ target: 'none' });
    expect(notice()).toMatchObject({ tone: 'success', text: t('dmn.import.done', { n: 2 }) });
  });

  it('asks before it replaces decisions, and stores nothing until the answer is yes (D4)', async () => {
    saveDmn(FULL, 'none');
    const before = loadDmn()!.xml;
    await importDmnText(C7, 'c7.dmn');
    expect(useDmnStore.getState().pendingImport).toMatchObject({ fileName: 'c7.dmn', current: 2 });
    expect(loadDmn()!.xml).toBe(before);
    confirmPendingImport();
    expect(useDmnStore.getState().pendingImport).toBeNull();
    expect(loadDmn()!.xml).not.toBe(before);
    expect(useDmnStore.getState().workspaceOpen).toBe(true);
  });

  it('leaves the decisions alone when the question is dropped', async () => {
    saveDmn(FULL, 'none');
    await importDmnText(C7, 'c7.dmn');
    useDmnStore.getState().setPendingImport(null);
    confirmPendingImport();
    expect(loadDmn()!.xml).toBe(FULL);
  });

  it('writes the file for the engine of the diagram and warns about a file for another engine', async () => {
    saveDmn(FULL, 'c8');
    await importDmnText(C7, 'c7.dmn');
    const pending = useDmnStore.getState().pendingImport!;
    expect(pending.target).toBe('c8');
    expect(pending.warnings[0]).toBe(t('dmn.import.foreign', { file: t('target.c7'), engine: t('target.c8') }));
  });

  it('lets the process decide the engine', async () => {
    const { getTemplate } = await import('@/features/chat/templates');
    useAppStore.setState({ richGraph: { ...getTemplate('leave-request', 'en'), target: 'c7' } });
    await importDmnText(FULL, 'full.dmn');
    expect(loadDmn()?.target).toBe('c7');
    expect(loadDmn()?.xml).toContain('historyTimeToLive');
  });

  it('converts DMN 1.1 to 1.3 and says so', async () => {
    await importDmnText(DMN11, 'dinner.dmn');
    expect(loadDmn()?.xml).toContain('DMN/20191111');
    expect(notice()?.body).toContain(t('dmn.import.migrated'));
  });
});

describe('exportDmn', () => {
  it('downloads the decisions as .dmn, written for the engine', async () => {
    saveDmn(FULL, 'c7');
    await exportDmn();
    expect(downloadBlob).toHaveBeenCalledTimes(1);
    const [blob, name] = vi.mocked(downloadBlob).mock.calls[0];
    expect(name).toMatch(/\.dmn$/);
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(blob);
    });
    expect(text).toContain('historyTimeToLive');
  });

  it('downloads nothing when there are no decisions', async () => {
    await exportDmn();
    expect(downloadBlob).not.toHaveBeenCalled();
  });

  it('flushes the edits of the open editor first', async () => {
    const flush = vi.fn().mockResolvedValue(null);
    useDmnStore.setState({ api: { open: vi.fn(), undo: vi.fn(), redo: vi.fn(), flush, setDecisionId: vi.fn(), deselect: vi.fn() } });
    saveDmn(FULL, 'none');
    await exportDmn();
    expect(flush).toHaveBeenCalled();
  });
});

describe('undoAiChange', () => {
  it('puts the decisions back as they were and has the editor show them', async () => {
    saveDmn(FULL, 'none');
    pushDmnSnapshot('before AI');
    saveDmn(C7, 'none');
    useDmnStore.getState().reload();
    const revision = useDmnStore.getState().revision;
    await undoAiChange();
    expect(loadDmn()?.xml).toBe(FULL);
    expect(useDmnStore.getState()).toMatchObject({ xml: FULL, snapshotCount: 0, revision: revision + 1, focusId: null });
  });

  it('does nothing without a snapshot', async () => {
    saveDmn(FULL, 'none');
    await undoAiChange();
    expect(loadDmn()?.xml).toBe(FULL);
  });
});

describe('deleteAllDecisions', () => {
  it('clears the stored decisions, keeps a snapshot, and undo brings them back', async () => {
    saveDmn(FULL, 'none');
    useDmnStore.getState().reload();
    const revision = useDmnStore.getState().revision;
    await deleteAllDecisions();
    expect(loadDmn()).toBeNull();
    expect(useDmnStore.getState()).toMatchObject({ xml: null, count: 0, snapshotCount: 1, revision: revision + 1 });
    await undoAiChange();
    expect(loadDmn()?.xml).toBe(FULL);
    expect(useDmnStore.getState().count).toBe(countDecisions(FULL));
  });
});
