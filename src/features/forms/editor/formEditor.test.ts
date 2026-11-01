import { beforeEach, describe, expect, it } from 'vitest';
import { addField, moveField, updateField } from '@/lib/forms/formOps';
import { loadForms } from '@/lib/forms/formStorage';
import { markTabStale, resetPageState } from '@/lib/workspace';
import { field, form, ids } from '@/lib/forms/testUtils';
import { useFormsStore } from '../formsStore';
import {
  chain,
  commitExternal,
  conditionOrderWarning,
  createBlankForm,
  deleteForm,
  duplicateFieldsOp,
  editingLocked,
  historyFlags,
  orderAfterMove,
  redoEdit,
  removeFieldsOp,
  reorderOp,
  restoreForm,
  runOp,
  undoEdit,
} from './formEditor';

const T = 't1';
const spec = () => form([field('a'), field('b'), field('c'), field('d')], T);
const keys = () => useFormsStore.getState().forms[T].fields.map((f) => f.key);
const stored = () => loadForms().forms[T];

beforeEach(() => {
  localStorage.clear();
  resetPageState();
  useFormsStore.setState({
    forms: {},
    histories: {},
    gen: null,
    review: null,
    notice: null,
    selection: [],
  });
});

describe('createBlankForm', () => {
  it('stores an empty form for a task and shows it', () => {
    expect(createBlankForm(T, 'Work')).toBe(true);
    expect(useFormsStore.getState().forms[T].fields).toEqual([]);
    expect(stored().taskId).toBe(T);
    expect(loadForms().names[T]).toBe('Work');
  });

  it('keeps an existing form', () => {
    useFormsStore.setState({ forms: { [T]: spec() } });
    createBlankForm(T);
    expect(keys()).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('runOp', () => {
  beforeEach(() => {
    useFormsStore.setState({ forms: { [T]: spec() } });
  });

  it('writes the change to storage and the store at once', () => {
    const result = runOp(T, (s) => moveField(s, 'id_a', 2));
    expect(result?.ok).toBe(true);
    expect(keys()).toEqual(['b', 'c', 'a', 'd']);
    expect(stored().fields.map((f) => f.key)).toEqual(['b', 'c', 'a', 'd']);
  });

  it('undoes and redoes, in the store and in storage', () => {
    runOp(T, (s) => moveField(s, 'id_a', 2));
    runOp(T, (s) => addField(s, { kind: 'text', label: 'Extra' }, { newId: ids() }));
    expect(keys()).toEqual(['b', 'c', 'a', 'd', 'extra']);
    undoEdit(T);
    expect(keys()).toEqual(['b', 'c', 'a', 'd']);
    expect(stored().fields).toHaveLength(4);
    undoEdit(T);
    expect(keys()).toEqual(['a', 'b', 'c', 'd']);
    redoEdit(T);
    expect(keys()).toEqual(['b', 'c', 'a', 'd']);
    const { forms, histories } = useFormsStore.getState();
    expect(historyFlags(forms, histories, T)).toEqual({ undo: true, redo: true });
  });

  it('joins a run of typing with the same coalesce key into one undo step', () => {
    for (const label of ['N', 'Ne', 'New'])
      runOp(T, (s) => updateField(s, 'id_a', { label }), 'label:id_a');
    expect(useFormsStore.getState().forms[T].fields[0].label).toBe('New');
    undoEdit(T);
    expect(useFormsStore.getState().forms[T].fields[0].label).toBe('a');
  });

  it('returns the refusal and leaves the form alone when an op fails', () => {
    const result = runOp(T, (s) => updateField(s, 'id_a', { key: 'b' }));
    expect(result).toMatchObject({ ok: false, error: 'keyTaken' });
    expect(keys()).toEqual(['a', 'b', 'c', 'd']);
    expect(useFormsStore.getState().histories[T]).toBeUndefined();
  });

  it('starts a fresh history when the form was replaced by something else (an AI apply)', () => {
    runOp(T, (s) => moveField(s, 'id_a', 2));
    useFormsStore.setState({ forms: { [T]: spec() } });
    const { forms, histories } = useFormsStore.getState();
    expect(historyFlags(forms, histories, T)).toEqual({ undo: false, redo: false });
    runOp(T, (s) => moveField(s, 'id_b', 3));
    undoEdit(T);
    expect(keys()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('does nothing while the AI writes or a draft waits', () => {
    useFormsStore.setState({
      review: { order: [], results: {}, names: {}, failed: [], skipped: [], issues: [] },
    });
    expect(editingLocked()).toBe(true);
    expect(runOp(T, (s) => moveField(s, 'id_a', 2))).toBeNull();
    expect(keys()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('returns null for a task without a form', () => {
    expect(runOp('other', (s) => moveField(s, 'x', 0))).toBeNull();
  });

  it('refuses and says so when the storage cannot be written (stale tab)', () => {
    markTabStale();
    const result = runOp(T, (s) => moveField(s, 'id_a', 2));
    expect(result).toMatchObject({ ok: false });
    expect(keys()).toEqual(['a', 'b', 'c', 'd']);
    expect(useFormsStore.getState().notice).toMatch(/could not be saved/i);
  });
});

describe('chain and bulk ops', () => {
  it('applies steps in order and cancels all of them when one is refused', () => {
    const s = spec();
    const two = chain([(x) => moveField(x, 'id_a', 3), (x) => moveField(x, 'id_b', 3)])(s);
    expect(two.ok && two.spec.fields.map((f) => f.key)).toEqual(['c', 'd', 'a', 'b']);
    const bad = chain([(x) => moveField(x, 'id_a', 3), (x) => moveField(x, 'nope', 0)])(s);
    expect(bad.ok).toBe(false);
    expect(bad.spec).toBe(s);
  });

  it('removes and duplicates several fields as one step', () => {
    const s = spec();
    const removed = removeFieldsOp(['id_a', 'id_c'])(s);
    expect(removed.ok && removed.spec.fields.map((f) => f.key)).toEqual(['b', 'd']);
    const copied = duplicateFieldsOp(['id_a', 'id_b'])(s);
    expect(copied.ok && copied.spec.fields.map((f) => f.key)).toEqual([
      'a',
      'a2',
      'b',
      'b2',
      'c',
      'd',
    ]);
  });
});

describe('reorderOp and orderAfterMove', () => {
  it('puts the fields in the order given and keeps the rest after them', () => {
    const r = reorderOp(['id_c', 'id_a'])(spec());
    expect(r.ok && r.spec.fields.map((f) => f.key)).toEqual(['c', 'a', 'b', 'd']);
  });

  it('moves one field or a group next to an anchor', () => {
    const s = spec();
    expect(orderAfterMove(s, ['id_a'], 'id_c', 'after')).toEqual(['id_b', 'id_c', 'id_a', 'id_d']);
    expect(orderAfterMove(s, ['id_d'], 'id_b', 'before')).toEqual(['id_a', 'id_d', 'id_b', 'id_c']);
    expect(orderAfterMove(s, ['id_c', 'id_a'], 'id_d', 'after')).toEqual([
      'id_b',
      'id_d',
      'id_a',
      'id_c',
    ]);
  });

  it('is a no-op when the anchor is one of the moved fields', () => {
    expect(orderAfterMove(spec(), ['id_a', 'id_b'], 'id_b', 'after')).toBeNull();
  });

  it('a drag that changes nothing leaves the form untouched', () => {
    const s = spec();
    const order = orderAfterMove(s, ['id_b'], 'id_a', 'after')!;
    const r = reorderOp(order)(s);
    expect(r.ok && r.spec).toBe(s);
  });
});

describe('deleteForm and restoreForm', () => {
  it('removes the form and brings the same one back', () => {
    useFormsStore.setState({ forms: { [T]: spec() } });
    runOp(T, (s) => moveField(s, 'id_a', 2));
    const removed = deleteForm(T);
    expect(removed?.fields).toHaveLength(4);
    expect(useFormsStore.getState().forms[T]).toBeUndefined();
    expect(loadForms().forms[T]).toBeUndefined();
    expect(restoreForm(removed!)).toBe(true);
    expect(keys()).toEqual(['b', 'c', 'a', 'd']);
    expect(stored().taskId).toBe(T);
  });
});

describe('conditionOrderWarning', () => {
  const s = form(
    [field('type'), field('reason', { showIf: { field: 'type', op: 'filled' } }), field('other')],
    T
  );

  it('is quiet while every condition reads a field above it', () => {
    expect(conditionOrderWarning(s, ['id_type', 'id_reason', 'id_other'])).toBeNull();
    expect(conditionOrderWarning(s, ['id_other', 'id_type', 'id_reason'])).toBeNull();
  });

  it('names the field that would sit above the one that decides it', () => {
    expect(conditionOrderWarning(s, ['id_reason', 'id_type', 'id_other'])).toEqual({
      field: 'reason',
      source: 'type',
    });
  });
});

describe('commitExternal', () => {
  it('makes a change written elsewhere one undo step and shows it', () => {
    const before = spec();
    useFormsStore.setState({ forms: { [T]: before } });
    const after = addField(before, { kind: 'text', label: 'Email' }, { newId: ids('x') });
    expect(after.ok).toBe(true);
    if (!after.ok) return;
    commitExternal(T, before, after.spec);
    expect(useFormsStore.getState().forms[T]).toBe(after.spec);
    expect(historyFlags(useFormsStore.getState().forms, useFormsStore.getState().histories, T)).toEqual({
      undo: true,
      redo: false,
    });
  });

  it('is taken back by the workspace Undo, which writes the old form', () => {
    const before = spec();
    useFormsStore.setState({ forms: { [T]: before } });
    const after = updateField(before, 'id_a', { label: 'Changed' });
    if (!after.ok) throw new Error('op');
    commitExternal(T, before, after.spec);
    undoEdit(T);
    expect(useFormsStore.getState().forms[T]).toBe(before);
    expect(stored().fields[0].label).toBe('a');
  });

  it('joins the steps already made by hand in that form', () => {
    useFormsStore.setState({ forms: { [T]: spec() } });
    runOp(T, (s) => updateField(s, 'id_a', { label: 'One' }));
    const before = useFormsStore.getState().forms[T];
    const after = updateField(before, 'id_b', { label: 'Two' });
    if (!after.ok) throw new Error('op');
    commitExternal(T, before, after.spec);
    undoEdit(T);
    undoEdit(T);
    expect(useFormsStore.getState().forms[T].fields[0].label).toBe('a');
  });

  it('starts a history for a new form without an undo step', () => {
    const fresh = spec();
    commitExternal(T, undefined, fresh);
    expect(useFormsStore.getState().forms[T]).toBe(fresh);
    expect(historyFlags(useFormsStore.getState().forms, useFormsStore.getState().histories, T).undo).toBe(false);
  });
});
