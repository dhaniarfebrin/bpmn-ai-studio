import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveRichGraph } from '../richGraphStorage';
import { STORAGE_BUDGET_CHARS, getStoragePort, storageUsage } from '../storagePort';
import { blackBoxGraph } from '../testing/blackBoxGraph';
import { watchOtherTabs } from '../tabSync';
import {
  SCOPED_BASE_KEYS,
  createDiagram,
  deleteDiagram,
  exportWorkspace,
  importWorkspace,
  listDiagrams,
  markTabStale,
  resetPageState,
  scopedKey,
  setActiveDiagramId,
} from '../workspace';
import { FORMS_KEY_V1, FORM_SNAPSHOT_KEY_V1 } from '../storageSchema';
import { createFormSpec, type FormSpec } from './formSpec';
import {
  clearFormSnapshots,
  clearForms,
  countFormSnapshots,
  getLatestFormSnapshot,
  isFormsWriteBlocked,
  listOrphans,
  loadForms,
  normalizeTaskName,
  planReconcile,
  pruneOrphans,
  pushFormSnapshot,
  reconcileForms,
  removeForm,
  saveForm,
  saveManyForms,
  undoToFormSnapshot,
} from './formStorage';
import { field, form } from './testUtils';

const key = () => scopedKey(FORMS_KEY_V1);
const snapKey = () => scopedKey(FORM_SNAPSHOT_KEY_V1);
const stored = () => JSON.parse(localStorage.getItem(key()) as string);

beforeEach(() => {
  localStorage.clear();
  resetPageState();
});
afterEach(() => vi.restoreAllMocks());

describe('save and load', () => {
  it('loads nothing from an empty store', () => {
    expect(loadForms()).toEqual({ forms: {}, names: {}, kept: {} });
  });

  it('round-trips a form with the task name, keyed by task id', () => {
    const f = form([field('amount', { kind: 'number' })], 'Task_1');
    expect(saveForm(f, 'Approve')).toBe(true);
    const state = loadForms();
    expect(state.forms.Task_1).toEqual(f);
    expect(state.names).toEqual({ Task_1: 'Approve' });
    expect(stored().version).toBe(1);
  });

  it('keeps forms of other diagrams apart', () => {
    saveForm(form([field('a')], 'T'), 'T');
    const other = createDiagram('Other');
    setActiveDiagramId(other.id);
    resetPageState();
    expect(loadForms().forms).toEqual({});
    expect(localStorage.getItem(scopedKey(FORMS_KEY_V1, 'default'))).not.toBeNull();
  });

  it('removes one form and its name, and clears the record', () => {
    saveForm(form([field('a')], 'A'), 'A');
    saveForm(form([field('b')], 'B'), 'B');
    expect(removeForm('A')).toBe(true);
    expect(Object.keys(loadForms().forms)).toEqual(['B']);
    expect(loadForms().names).toEqual({ B: 'B' });
    clearForms();
    expect(localStorage.getItem(key())).toBeNull();
  });

  it('saveManyForms replaces forms of the same task and merges names', () => {
    saveForm(form([field('a')], 'A'), 'A');
    saveManyForms([form([field('x')], 'A'), form([field('y')], 'B')], { B: 'Bee' });
    const state = loadForms();
    expect(state.forms.A.fields[0].key).toBe('x');
    expect(state.names).toEqual({ A: 'A', B: 'Bee' });
  });

  it('touches the diagram on save', () => {
    const before = listDiagrams()[0].updatedAt;
    saveForm(form([field('a')], 'A'));
    expect(listDiagrams()[0].updatedAt).not.toBe(before);
  });

  it('returns false instead of throwing when the store is full', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    expect(saveForm(form([field('a')], 'A'))).toBe(false);
  });

  it('writes nothing once the tab is stale', () => {
    markTabStale();
    expect(saveForm(form([field('a')], 'A'))).toBe(false);
    expect(localStorage.getItem(key())).toBeNull();
  });

  it('drops a corrupt record to empty and overwrites it on the next save', () => {
    localStorage.setItem(key(), '{nope');
    expect(loadForms().forms).toEqual({});
    expect(saveForm(form([field('a')], 'A'))).toBe(true);
    expect(Object.keys(loadForms().forms)).toEqual(['A']);
  });
});

describe('newer versions', () => {
  it('shows nothing and writes nothing when the record is from a newer build', () => {
    const raw = JSON.stringify({ version: 2, forms: { A: { whatever: true } } });
    localStorage.setItem(key(), raw);
    expect(loadForms().forms).toEqual({});
    expect(isFormsWriteBlocked()).toBe(true);
    expect(saveForm(form([field('a')], 'A'))).toBe(false);
    expect(removeForm('A')).toBe(true);
    clearForms();
    expect(localStorage.getItem(key())).toBe(raw);
  });

  it('treats a forms.v2 key next to this diagram as a newer build', () => {
    localStorage.setItem('bpmn-studio.forms.v2', '{}');
    expect(isFormsWriteBlocked()).toBe(true);
    expect(saveForm(form([field('a')], 'A'))).toBe(false);
  });

  it('writes a form with a newer schemaVersion back untouched', () => {
    const future = { schemaVersion: 9, taskId: 'F', fields: [], extra: 1 };
    localStorage.setItem(
      key(),
      JSON.stringify({ version: 1, forms: { F: future, A: form([field('a')], 'A') }, names: {} })
    );
    expect(Object.keys(loadForms().forms)).toEqual(['A']);
    saveForm(form([field('b')], 'B'));
    expect(stored().forms.F).toEqual(future);
    expect(Object.keys(stored().forms).sort()).toEqual(['A', 'B', 'F']);
  });

  it('drops a form entry that cannot be read from the visible forms but keeps its raw record', () => {
    localStorage.setItem(
      key(),
      JSON.stringify({ version: 1, forms: { Bad: { fields: 'x' }, A: form([field('a')], 'A') } })
    );
    expect(Object.keys(loadForms().forms)).toEqual(['A']);
    saveForm(form([field('b')], 'B'));
    expect(stored().forms.Bad).toEqual({ fields: 'x' });
  });
});

describe('orphans and re-attach', () => {
  const tasks = (...pairs: [string, string][]) => pairs.map(([id, name]) => ({ id, name }));

  it('a deleted task leaves an orphan that is stored but listed apart', () => {
    saveForm(form([field('a')], 'T1'), 'Review');
    saveForm(form([field('b')], 'T2'), 'Approve');
    const result = reconcileForms(tasks(['T2', 'Approve']));
    expect(result.orphans).toEqual(['T1']);
    expect(result.reattached).toEqual([]);
    expect(Object.keys(loadForms().forms).sort()).toEqual(['T1', 'T2']);
    expect(listOrphans(tasks(['T2', 'Approve']))).toEqual(['T1']);
  });

  it('re-attaches an orphan to a new task with the same name and reports it', () => {
    saveForm(form([field('a')], 'Old'), 'Review request');
    const result = reconcileForms(tasks(['New', '  review  REQUEST ']));
    expect(result.reattached).toEqual([{ from: 'Old', to: 'New', name: '  review  REQUEST ' }]);
    expect(result.orphans).toEqual([]);
    const state = loadForms();
    expect(Object.keys(state.forms)).toEqual(['New']);
    expect(state.forms.New.taskId).toBe('New');
    expect(state.forms.New.fields[0].key).toBe('a');
    expect(state.names).toEqual({ New: '  review  REQUEST ' });
  });

  it('re-attaches after the task comes back with a fresh id (delete, then regenerate)', () => {
    saveForm(form([field('a')], 'T1'), 'Review');
    reconcileForms(tasks());
    expect(listOrphans(tasks())).toEqual(['T1']);
    const result = reconcileForms(tasks(['T9', 'Review']));
    expect(result.reattached.map((r) => r.to)).toEqual(['T9']);
    expect(listOrphans(tasks(['T9', 'Review']))).toEqual([]);
  });

  it('keeps the form when the task comes back with the same id', () => {
    saveForm(form([field('a')], 'T1'), 'Review');
    reconcileForms(tasks());
    const result = reconcileForms(tasks(['T1', 'Review']));
    expect(result).toEqual({ reattached: [], orphans: [] });
    expect(Object.keys(loadForms().forms)).toEqual(['T1']);
  });

  it('does not attach when the name is ambiguous or empty', () => {
    saveForm(form([field('a')], 'O1'), 'Same');
    saveForm(form([field('b')], 'O2'), 'Same');
    saveForm(form([field('c')], 'O3'), '');
    const result = reconcileForms(tasks(['N1', 'Same'], ['N2', ''], ['N3', 'Other']));
    expect(result.reattached).toEqual([]);
    expect(result.orphans.sort()).toEqual(['O1', 'O2', 'O3']);

    const two = reconcileForms(tasks(['N1', 'Same'], ['N4', 'same']));
    expect(two.reattached).toEqual([]);
  });

  it('does not take the form of a task that already has one', () => {
    saveForm(form([field('a')], 'Old'), 'Review');
    saveForm(form([field('b')], 'Live'), 'Review');
    const result = reconcileForms(tasks(['Live', 'Review']));
    expect(result.reattached).toEqual([]);
    expect(result.orphans).toEqual(['Old']);
  });

  it('points display fields of other forms at the moved task', () => {
    saveForm(form([field('amount', { kind: 'number' })], 'Old'), 'Collect');
    const show: FormSpec = createFormSpec('Next', {
      fields: [field('shown', { kind: 'display', label: 'Amount', sourceTaskId: 'Old' } as never)],
    });
    saveForm(show, 'Decide');
    reconcileForms(tasks(['New', 'Collect'], ['Next', 'Decide']));
    const next = loadForms().forms.Next.fields[0] as { sourceTaskId?: string };
    expect(next.sourceTaskId).toBe('New');
  });

  it('keeps stored task names current and writes only on a change', () => {
    saveForm(form([field('a')], 'T1'), 'Review');
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    reconcileForms(tasks(['T1', 'Review']));
    expect(setItem).not.toHaveBeenCalled();
    reconcileForms(tasks(['T1', 'Review v2']));
    expect(loadForms().names).toEqual({ T1: 'Review v2' });
  });

  it('prunes only the orphans', () => {
    saveForm(form([field('a')], 'T1'), 'Gone');
    saveForm(form([field('b')], 'T2'), 'Live');
    expect(pruneOrphans(tasks(['T2', 'Live']))).toBe(1);
    expect(Object.keys(loadForms().forms)).toEqual(['T2']);
    expect(loadForms().names).toEqual({ T2: 'Live' });
    expect(pruneOrphans(tasks(['T2', 'Live']))).toBe(0);
  });

  it('planReconcile is pure and normalizes names', () => {
    const forms = { A: form([field('a')], 'A') };
    const plan = planReconcile(forms, { A: 'Prüfen Antrag' }, tasks(['B', 'prufen   antrag']));
    expect(plan.attach).toEqual([{ from: 'A', to: 'B', name: 'prufen   antrag' }]);
    expect(forms.A.taskId).toBe('A');
    expect(normalizeTaskName('  É  x ')).toBe('e x');
  });
});

describe('form snapshots', () => {
  it('pushes before a generate and undoes to it', () => {
    saveForm(form([field('a')], 'T1'), 'One');
    expect(pushFormSnapshot('before AI')).toBe(1);
    saveManyForms([form([field('ai')], 'T1'), form([field('new')], 'T2')], { T2: 'Two' });
    const restored = undoToFormSnapshot();
    expect(Object.keys(restored!.forms)).toEqual(['T1']);
    expect(loadForms().forms.T1.fields[0].key).toBe('a');
    expect(loadForms().names).toEqual({ T1: 'One' });
    expect(countFormSnapshots()).toBe(0);
    expect(undoToFormSnapshot()).toBeNull();
  });

  it('keeps at most 5, newest last', () => {
    for (let i = 0; i < 7; i += 1) {
      saveForm(form([field(`f${i}`)], 'T1'), 'One');
      pushFormSnapshot(`s${i}`);
    }
    expect(countFormSnapshots()).toBe(5);
    expect(getLatestFormSnapshot()?.label).toBe('s6');
    const labels = JSON.parse(localStorage.getItem(snapKey()) as string).snapshots.map(
      (s: { label: string }) => s.label
    );
    expect(labels).toEqual(['s2', 's3', 's4', 's5', 's6']);
  });

  it('does not stack an identical snapshot', () => {
    saveForm(form([field('a')], 'T1'));
    pushFormSnapshot();
    expect(pushFormSnapshot()).toBe(1);
  });

  it('undo keeps the raw record of a newer form', () => {
    const future = { schemaVersion: 9, taskId: 'F', fields: [] };
    localStorage.setItem(key(), JSON.stringify({ version: 1, forms: { F: future }, names: {} }));
    saveForm(form([field('a')], 'T1'));
    pushFormSnapshot();
    saveForm(form([field('b')], 'T1'));
    undoToFormSnapshot();
    expect(stored().forms.F).toEqual(future);
  });

  it('keeps the snapshot when the restore write is refused', () => {
    saveForm(form([field('a')], 'T1'));
    pushFormSnapshot();
    saveForm(form([field('b')], 'T1'));
    markTabStale();
    expect(undoToFormSnapshot()).toBeNull();
    expect(countFormSnapshots()).toBe(1);
  });

  it('ignores a snapshot record from a newer build and never overwrites it', () => {
    const raw = JSON.stringify({ version: 2, snapshots: [] });
    localStorage.setItem(snapKey(), raw);
    saveForm(form([field('a')], 'T1'));
    expect(pushFormSnapshot()).toBe(0);
    clearFormSnapshots();
    expect(localStorage.getItem(snapKey())).toBe(raw);
  });

  it('clears snapshots', () => {
    saveForm(form([field('a')], 'T1'));
    pushFormSnapshot();
    clearFormSnapshots();
    expect(countFormSnapshots()).toBe(0);
  });
});

describe('workspace integration', () => {
  it('registers both form keys, appended after the existing ones', () => {
    const at = SCOPED_BASE_KEYS.indexOf(FORMS_KEY_V1);
    expect(at).toBeGreaterThanOrEqual(6);
    expect(SCOPED_BASE_KEYS.slice(at, at + 2)).toEqual([FORMS_KEY_V1, FORM_SNAPSHOT_KEY_V1]);
    expect(SCOPED_BASE_KEYS.slice(0, 5)[0]).toBe('bpmn-studio.richGraph.v1');
  });

  it('deleting a diagram deletes its forms and form snapshots, not those of another diagram', () => {
    const doomed = createDiagram('Doomed');
    const keep = createDiagram('Keep');
    for (const d of [doomed, keep]) {
      localStorage.setItem(scopedKey(FORMS_KEY_V1, d.id), '{"version":1,"forms":{}}');
      localStorage.setItem(scopedKey(FORM_SNAPSHOT_KEY_V1, d.id), '{"version":1,"snapshots":[]}');
    }
    deleteDiagram(doomed.id);
    expect(localStorage.getItem(scopedKey(FORMS_KEY_V1, doomed.id))).toBeNull();
    expect(localStorage.getItem(scopedKey(FORM_SNAPSHOT_KEY_V1, doomed.id))).toBeNull();
    expect(localStorage.getItem(scopedKey(FORMS_KEY_V1, keep.id))).not.toBeNull();
  });

  it('tab sync marks the tab stale when another tab writes the forms keys of this diagram, not another', () => {
    const other = createDiagram('Other');
    const onChange = vi.fn();
    const stop = watchOtherTabs(onChange);
    const fire = (k: string) => window.dispatchEvent(new StorageEvent('storage', { key: k }));
    fire(scopedKey(FORMS_KEY_V1, other.id));
    fire(scopedKey(FORM_SNAPSHOT_KEY_V1, other.id));
    expect(onChange).not.toHaveBeenCalled();
    fire(FORMS_KEY_V1);
    fire(FORM_SNAPSHOT_KEY_V1);
    expect(onChange).toHaveBeenCalledTimes(2);
    stop();
  });
});

describe('backup', () => {
  const importedId = () => listDiagrams().at(-1)!.id;

  it('round-trips forms and task names through export and import', () => {
    saveRichGraph(blackBoxGraph());
    const a = form([field('amount', { kind: 'number', required: true })], 'T1');
    saveForm(a, 'Approve');
    saveForm(form([field('x')], 'Gone'), 'Deleted task');
    pushFormSnapshot('scratch');
    const json = exportWorkspace();
    const entry = JSON.parse(json).diagrams[0];
    expect(entry.forms.version).toBe(1);
    expect(Object.keys(entry.forms.forms).sort()).toEqual(['Gone', 'T1']);
    expect(json).not.toContain('scratch');

    expect(importWorkspace(json)).toEqual({ imported: 1, skipped: 0 });
    const record = JSON.parse(
      localStorage.getItem(scopedKey(FORMS_KEY_V1, importedId())) as string
    );
    expect(record.forms.T1).toEqual(a);
    expect(record.names).toEqual({ T1: 'Approve', Gone: 'Deleted task' });
    expect(localStorage.getItem(scopedKey(FORM_SNAPSHOT_KEY_V1, importedId()))).toBeNull();
  });

  it('exports no forms member when the diagram has none', () => {
    saveRichGraph(blackBoxGraph());
    expect(JSON.parse(exportWorkspace()).diagrams[0].forms).toBeUndefined();
  });

  it('imports a backup without forms, and one from an app that knows no forms', () => {
    saveRichGraph(blackBoxGraph());
    const data = JSON.parse(exportWorkspace());
    delete data.diagrams[0].forms;
    expect(importWorkspace(JSON.stringify(data))).toEqual({ imported: 1, skipped: 0 });
    expect(localStorage.getItem(scopedKey(FORMS_KEY_V1, importedId()))).toBeNull();
  });

  it('drops invalid or newer forms from a backup but still imports the diagram', () => {
    saveRichGraph(blackBoxGraph());
    saveForm(form([field('a')], 'T1'), 'One');
    const data = JSON.parse(exportWorkspace());
    data.diagrams[0].forms.forms.Bad = { fields: 'x' };
    data.diagrams[0].forms.forms.Future = { schemaVersion: 9, fields: [] };
    importWorkspace(JSON.stringify(data));
    const record = JSON.parse(
      localStorage.getItem(scopedKey(FORMS_KEY_V1, importedId())) as string
    );
    expect(Object.keys(record.forms)).toEqual(['T1']);

    data.diagrams[0].forms.version = 2;
    importWorkspace(JSON.stringify(data));
    expect(localStorage.getItem(scopedKey(FORMS_KEY_V1, importedId()))).toBeNull();
    expect(listDiagrams()).toHaveLength(3);
  });

  it('refuses to export forms a newer build wrote, instead of dropping them', () => {
    saveRichGraph(blackBoxGraph());
    localStorage.setItem(key(), JSON.stringify({ version: 2, forms: {} }));
    expect(() => exportWorkspace()).toThrow();
    localStorage.setItem(
      key(),
      JSON.stringify({ version: 1, forms: { F: { schemaVersion: 9, fields: [] } } })
    );
    expect(() => exportWorkspace()).toThrow();
  });

  it('rolls back the imported diagram when the forms write does not fit', () => {
    saveRichGraph(blackBoxGraph());
    saveForm(form([field('a')], 'T1'), 'One');
    const json = exportWorkspace();
    const realSet = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      k: string,
      v: string
    ) {
      if (k.startsWith('bpmn-studio.forms.v1@'))
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      return realSet.call(this, k, v);
    });
    expect(() => importWorkspace(json)).toThrow();
    expect(listDiagrams()).toHaveLength(1);
    expect(localStorage.getItem(scopedKey(FORMS_KEY_V1, 'default'))).not.toBeNull();
    expect(
      getStoragePort()!
        .keys()
        .filter((k) => k.includes('@'))
    ).toEqual([]);
  });
});

describe('storage budget', () => {
  it('keeps a heavy set of 20 forms (15 fields, 6 options each) plus 5 form snapshots under half of the quota', () => {
    const rich = (taskId: string) =>
      form(
        Array.from({ length: 15 }, (_, i) =>
          field(`field${i}`, {
            kind: 'select',
            label: `A fairly long label for field number ${i}`,
            help: 'Some help text that explains what to enter here, in a sentence or two.',
            options: Array.from({ length: 6 }, (_, o) => ({
              value: `opt${o}`,
              label: `Option ${o} label`,
            })),
          })
        ),
        taskId
      );
    const forms = Array.from({ length: 20 }, (_, i) => rich(`Task_${i}`));
    saveManyForms(forms, Object.fromEntries(forms.map((f) => [f.taskId, `Task name ${f.taskId}`])));
    const formsChars = getStoragePort()!.estimateSize();
    for (let i = 0; i < 5; i += 1) {
      saveForm({ ...forms[0], title: `v${i}` }, 'x');
      pushFormSnapshot(`s${i}`);
    }
    const total = getStoragePort()!.estimateSize();
    console.info(
      `[forms budget] 20 forms ${formsChars} chars; with 5 snapshots ${total} chars (${((total / STORAGE_BUDGET_CHARS) * 100).toFixed(1)}%)`
    );
    expect(storageUsage(getStoragePort()!).used).toBe(total);
    expect(total).toBeLessThan(STORAGE_BUDGET_CHARS * 0.5);
    expect(formsChars).toBeLessThan(STORAGE_BUDGET_CHARS * 0.1);
  });
});
