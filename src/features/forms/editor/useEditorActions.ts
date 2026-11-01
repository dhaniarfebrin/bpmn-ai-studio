import { useCallback } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/i18n';
import type { MessageKey } from '@/i18n';
import { moveFieldBy, updateField, type OpResult } from '@/lib/forms/formOps';
import { FORM_LIMITS, isInputKind, newFieldId, type FormSpec } from '@/lib/forms/formSpec';
import { useFormsStore } from '../formsStore';
import { useTaskRows } from '../taskRows';
import {
  announceRemoved,
  createBlankForm,
  duplicateFieldsOp,
  patchFieldsOp,
  removeFieldsOp,
  reorderOp,
  redoEdit,
  runOp,
  undoEdit,
} from './formEditor';
import {
  addPaletteItem,
  addTemplate,
  displaySource,
  paletteItem,
  templateById,
  type DisplaySource,
} from './palette';
import { nextSelection, type ClickMods } from './selection';

/** Everything the editor does to the form of one task, as plain functions for the palette, the paper and the inspector. */
export function useEditorActions(taskId: string, taskName: string) {
  const t = useT();
  const { ctx } = useTaskRows();

  const setSelection = useCallback((ids: string[]) => {
    useFormsStore.getState().setSelection(ids);
    useAppStore.getState().setSelectedFieldId(ids[ids.length - 1] ?? null);
  }, []);
  const current = (): FormSpec | undefined => useFormsStore.getState().forms[taskId];
  const selected = (): string[] => useFormsStore.getState().selection;

  const run = useCallback(
    (op: (spec: FormSpec) => OpResult, coalesce?: string): OpResult | null => {
      const result = runOp(taskId, op, coalesce);
      if (result && !result.ok && result.detail !== 'save')
        useFormsStore
          .getState()
          .setNotice(
            result.error === 'limit'
              ? t('forms.editor.limit', { n: FORM_LIMITS.fields })
              : t('forms.editor.refused')
          );
      return result;
    },
    [taskId, t]
  );

  const ensure = useCallback(
    () => !!useFormsStore.getState().forms[taskId] || createBlankForm(taskId, taskName),
    [taskId, taskName]
  );

  const texts = { label: (key: MessageKey) => t(key) };

  const sources = (): DisplaySource[] => {
    const forms = useFormsStore.getState().forms;
    return (ctx?.ancestors[taskId] ?? []).flatMap((id) =>
      (forms[id]?.fields ?? [])
        .filter((f) => isInputKind(f.kind) && f.kind !== 'file')
        .map((field) => ({ field, taskId: id }))
    );
  };

  /** Where a click-added field goes: under the field being edited, else at the end. */
  const placement = () => {
    const afterId = selected()[selected().length - 1];
    return afterId ? { afterId } : {};
  };

  return {
    form: useFormsStore((s) => s.forms[taskId]),
    run,
    ensure,
    setSelection,
    select: (id: string, mods: ClickMods) => {
      const order = current()?.fields.map((f) => f.id) ?? [];
      setSelection(nextSelection(selected(), order, id, mods));
    },
    clearSelection: () => setSelection([]),
    /** A palette item added by click or Enter (`at` is where a drop landed). */
    addItem: (itemId: string, at?: { afterId?: string; index?: number }) => {
      const item = paletteItem(itemId);
      if (!item || !ensure()) return;
      const spec = current()!;
      const id = newFieldId();
      const extra =
        item.kind === 'display' ? (displaySource(spec, sources()) ?? undefined) : undefined;
      const result = run((s) =>
        addPaletteItem(s, item, texts, { ...(at ?? placement()), newId: () => id }, extra)
      );
      if (result?.ok) setSelection([id]);
    },
    addTemplateById: (templateId: string, at?: { afterId?: string; index?: number }) => {
      const template = templateById(templateId);
      if (!template || !ensure()) return;
      const ids: string[] = [];
      const newId = () => {
        const id = newFieldId();
        ids.push(id);
        return id;
      };
      const result = run((s) =>
        addTemplate(s, template, (k) => t(k), { ...(at ?? placement()), newId })
      );
      if (result?.ok && ids[0]) setSelection([ids[0]]);
    },
    /** A "Start blank" or "Start from template" on a task that has no form yet. */
    startBlank: () => ensure(),
    reorder: (order: string[]) => run(reorderOp(order)),
    moveBy: (id: string, delta: number) => run((s) => moveFieldBy(s, id, delta)),
    duplicate: (ids: string[]) => {
      const before = new Set(current()?.fields.map((f) => f.id));
      const result = run(duplicateFieldsOp(ids));
      if (result?.ok) {
        const added = result.spec.fields.filter((f) => !before.has(f.id)).map((f) => f.id);
        if (added.length) setSelection(added);
      }
    },
    remove: (ids: string[]) => {
      const spec = current();
      if (!spec || ids.length === 0) return;
      const name = spec.fields.find((f) => f.id === ids[0])?.label || t('forms.dnd.unnamed');
      const result = run(removeFieldsOp(ids));
      if (!result?.ok) return;
      setSelection([]);
      announceRemoved(
        ids.length === 1
          ? t('forms.editor.removed', { name })
          : t('forms.editor.removedMany', { n: ids.length }),
        () => undoEdit(taskId)
      );
    },
    setWidth: (ids: string[], width: 'full' | 'half' | 'third') =>
      run(patchFieldsOp(ids, { width: width === 'full' ? undefined : width })),
    // Headings, dividers, notes and copies of earlier data have nothing to require.
    setRequired: (ids: string[], required: boolean) =>
      run(
        patchFieldsOp(
          ids.filter((id) => {
            const kind = current()?.fields.find((f) => f.id === id)?.kind;
            return kind !== undefined && isInputKind(kind);
          }),
          { required: required || undefined }
        )
      ),
    patch: (id: string, patch: Parameters<typeof updateField>[2], coalesce?: string) =>
      run((s) => updateField(s, id, patch), coalesce),
    undo: () => undoEdit(taskId),
    redo: () => redoEdit(taskId),
  };
}
