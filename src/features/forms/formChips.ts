import { t } from '@/i18n';
import { buildFormContext } from '@/lib/forms/formContext';
import type { FormSpec } from '@/lib/forms/formSpec';
import type { RichGraph } from '@/lib/richGraphSchema';

/** "Email · Review request": a picked field of the open form, as the composer chip shows it. */
export function formFieldLabel(field: { label: string }, taskName: string): string {
  return t('forms.chip.field', {
    field: field.label.trim() || t('forms.dnd.unnamed'),
    task: taskName.trim(),
  });
}

/** Chips for the composer: `id` is the field id, so the chip's X can take it out of the form's selection. */
export function formFieldChips(
  form: FormSpec | undefined,
  selection: readonly string[],
  taskName: string
): { id: string; label: string }[] {
  if (!form) return [];
  return selection.flatMap((id) => {
    const field = form.fields.find((f) => f.id === id);
    return field ? [{ id, label: formFieldLabel(field, taskName) }] : [];
  });
}

/** The form the workspace shows: the active task if it is a User Task, else the first one in flow order. */
export function activeFormTask(graph: RichGraph | null, activeId: string | null): string | null {
  if (!graph) return null;
  const ids = buildFormContext(graph).taskIds;
  return activeId && ids.includes(activeId) ? activeId : (ids[0] ?? null);
}
