import { t } from '@/i18n';
import {
  applyOp,
  canRedo,
  canUndo,
  historyReducer,
  initHistory,
  moveField,
  removeField,
  duplicateField,
  updateField,
  type FormHistory,
  type OpResult,
} from '@/lib/forms/formOps';
import { createFormSpec, type FormSpec } from '@/lib/forms/formSpec';
import { removeForm, saveForm } from '@/lib/forms/formStorage';
import { useFormsStore } from '../formsStore';

/**
 * The manual editor's one door to storage: every change is a pure op on the stored form, committed to that form's undo
 * history and written at once. Nothing here edits a form while the AI writes one or a draft waits for Apply.
 */

export const editingLocked = (): boolean => {
  const { gen, review } = useFormsStore.getState();
  return (gen !== null && !gen.error) || review !== null;
};

/** The undo history of a form, or a fresh one when the form was replaced by something that is not an editor step. */
function historyOf(taskId: string): FormHistory | null {
  const { forms, histories } = useFormsStore.getState();
  const form = forms[taskId];
  if (!form) return null;
  const known = histories[taskId];
  return known?.present === form ? known : initHistory(form);
}

function persist(taskId: string, history: FormHistory): boolean {
  if (!saveForm(history.present)) {
    useFormsStore.getState().setNotice(t('forms.editor.saveFailed'));
    return false;
  }
  const store = useFormsStore.getState();
  store.setHistory(taskId, history);
  useFormsStore.setState({ forms: { ...store.forms, [taskId]: history.present } });
  return true;
}

/**
 * Runs an op on the stored form of a task. `coalesce` joins a run of typing into one undo step. Null when there is no
 * form or editing is locked; otherwise the op's own result (a refused op leaves the form as it was).
 */
export function runOp(
  taskId: string,
  op: (spec: FormSpec) => OpResult,
  coalesce?: string
): OpResult | null {
  if (editingLocked()) return null;
  const history = historyOf(taskId);
  if (!history) return null;
  const { history: next, result } = applyOp(history, op, coalesce);
  if (result.ok && next.present !== history.present && !persist(taskId, next))
    return { ok: false, spec: history.present, error: 'invalidForm', detail: 'save' };
  return result;
}

/**
 * A change made outside the editor (the chat) that is already written to storage: it becomes one undo step of the
 * form, so the workspace Undo takes it back. Without a `before` (a new form) there is nothing to go back to.
 */
export function commitExternal(
  taskId: string,
  before: FormSpec | undefined,
  after: FormSpec
): void {
  const store = useFormsStore.getState();
  const known = store.histories[taskId];
  const base = known && known.present === before ? known : before ? initHistory(before) : null;
  store.setHistory(
    taskId,
    base ? historyReducer(base, { type: 'commit', spec: after }) : initHistory(after)
  );
  useFormsStore.setState({ forms: { ...useFormsStore.getState().forms, [taskId]: after } });
}

/** Steps of one change, applied in order on the result of the one before; the first refusal cancels all of them. */
export function chain(
  steps: readonly ((spec: FormSpec) => OpResult)[]
): (spec: FormSpec) => OpResult {
  return (spec) => {
    let current = spec;
    for (const step of steps) {
      const result = step(current);
      if (!result.ok) return { ...result, spec };
      current = result.spec;
    }
    return { ok: true, spec: current };
  };
}

/** Puts the fields in the order given (ids), the others keep their relative order after them. */
export function reorderOp(order: readonly string[]) {
  return (spec: FormSpec): OpResult => {
    const rest = spec.fields.map((f) => f.id).filter((id) => !order.includes(id));
    const wanted = [...order.filter((id) => spec.fields.some((f) => f.id === id)), ...rest];
    return chain(
      wanted.map((id, index) => (s: FormSpec) => {
        const at = s.fields.findIndex((f) => f.id === id);
        return at === index ? { ok: true as const, spec: s } : moveField(s, id, index);
      })
    )(spec);
  };
}

/** Ids in their new order after moving `moving` (in form order) next to `anchorId`: before it or after it. */
export function orderAfterMove(
  spec: FormSpec,
  moving: readonly string[],
  anchorId: string,
  side: 'before' | 'after'
): string[] | null {
  if (moving.includes(anchorId)) return null;
  const movingInOrder = spec.fields.map((f) => f.id).filter((id) => moving.includes(id));
  const rest = spec.fields.map((f) => f.id).filter((id) => !moving.includes(id));
  const at = rest.indexOf(anchorId);
  if (at < 0 || movingInOrder.length === 0) return null;
  rest.splice(side === 'before' ? at : at + 1, 0, ...movingInOrder);
  return rest;
}

export const removeFieldsOp = (ids: readonly string[]) =>
  chain(ids.map((id) => (s: FormSpec) => removeField(s, id)));
export const duplicateFieldsOp = (ids: readonly string[]) =>
  chain(ids.map((id) => (s: FormSpec) => duplicateField(s, id)));
export const patchFieldsOp = (ids: readonly string[], patch: Parameters<typeof updateField>[2]) =>
  chain(ids.map((id) => (s: FormSpec) => updateField(s, id, patch)));

export function undoEdit(taskId: string): void {
  const history = historyOf(taskId);
  if (!history || !canUndo(history) || editingLocked()) return;
  persist(taskId, historyReducer(history, { type: 'undo' }));
}

export function redoEdit(taskId: string): void {
  const history = historyOf(taskId);
  if (!history || !canRedo(history) || editingLocked()) return;
  persist(taskId, historyReducer(history, { type: 'redo' }));
}

/** Whether Undo and Redo have a step for this form (the store's own histories, for the header buttons). */
export function historyFlags(
  forms: Record<string, FormSpec>,
  histories: Record<string, FormHistory>,
  taskId: string
): { undo: boolean; redo: boolean } {
  const history = histories[taskId];
  if (!history || history.present !== forms[taskId]) return { undo: false, redo: false };
  return { undo: canUndo(history), redo: canRedo(history) };
}

/** An empty form for a task, so fields can be added by hand. Returns false when it could not be stored. */
export function createBlankForm(taskId: string, taskName?: string): boolean {
  const store = useFormsStore.getState();
  if (store.forms[taskId]) return true;
  const spec = createFormSpec(taskId);
  if (!saveForm(spec, taskName)) {
    store.setNotice(t('forms.editor.saveFailed'));
    return false;
  }
  store.setHistory(taskId, null);
  useFormsStore.setState({ forms: { ...useFormsStore.getState().forms, [taskId]: spec } });
  return true;
}

/** Removes the form of a task and hands back what was removed, so a toast can offer to bring it back. */
export function deleteForm(taskId: string): FormSpec | null {
  if (editingLocked()) return null;
  const store = useFormsStore.getState();
  const removed = store.forms[taskId];
  if (!removed) return null;
  if (!removeForm(taskId)) {
    store.setNotice(t('forms.editor.saveFailed'));
    return null;
  }
  const { [taskId]: _gone, ...forms } = useFormsStore.getState().forms;
  void _gone;
  store.setHistory(taskId, null);
  useFormsStore.setState({ forms, selection: [] });
  return removed;
}

/** Puts a removed form back as it was. */
export function restoreForm(spec: FormSpec): boolean {
  const store = useFormsStore.getState();
  if (!saveForm(spec)) {
    store.setNotice(t('forms.editor.saveFailed'));
    return false;
  }
  store.setHistory(spec.taskId, null);
  useFormsStore.setState({ forms: { ...useFormsStore.getState().forms, [spec.taskId]: spec } });
  return true;
}

let removedCounter = 0;
/** Shows the "removed, Undo" toast. */
export function announceRemoved(text: string, undo: () => void): void {
  useFormsStore.getState().setRemoved({ id: ++removedCounter, text, undo });
}

/** A condition the new order would put before the field it reads, as "field" and "source" labels. */
export function conditionOrderWarning(
  spec: FormSpec,
  order: readonly string[]
): { field: string; source: string } | null {
  const rank = new Map(order.map((id, i) => [id, i]));
  for (const f of spec.fields) {
    if (!f.showIf) continue;
    const source = spec.fields.find((x) => x.key === f.showIf!.field);
    if (!source) continue;
    if ((rank.get(source.id) ?? 0) > (rank.get(f.id) ?? 0))
      return { field: f.label || f.key, source: source.label || source.key };
  }
  return null;
}
