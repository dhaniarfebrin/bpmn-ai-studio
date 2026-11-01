import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { useAppStore } from '@/store/useAppStore';
import { openForm } from './useFormsActions';
import { useFormsStore } from './formsStore';
import type { TaskRow } from './taskRows';

/**
 * The task the top-bar Forms button opens: a selected User Task, else the task under review, else the last one
 * opened, else the first with a form, else the first task. Null when the diagram has no User Task.
 */
export function pickFormTask(
  rows: TaskRow[],
  selectedIds: string[],
  activeId: string | null,
  reviewOrder: string[] | null
): string | null {
  const known = new Set(rows.map((row) => row.id));
  const selected = selectedIds.find((id) => known.has(id));
  if (selected) return selected;
  const reviewing = reviewOrder?.[0];
  if (reviewing && known.has(reviewing)) return reviewing;
  if (activeId && known.has(activeId)) return activeId;
  return (rows.find((row) => row.status !== 'none') ?? rows[0])?.id ?? null;
}

/** Opens the form workspace from the top bar. The selection is read at click time, as the canvas owns it. */
export function openFormsWorkspace(rows: TaskRow[], getModeler: () => BpmnModeler | null): void {
  const selection = getModeler()?.get('selection') as { get: () => { id: string }[] } | undefined;
  const id = pickFormTask(
    rows,
    selection?.get().map((element) => element.id) ?? [],
    useAppStore.getState().activeFormTaskId,
    useFormsStore.getState().review?.order ?? null
  );
  if (id) openForm(id);
}
