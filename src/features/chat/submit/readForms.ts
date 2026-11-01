import { formFieldChips } from '@/features/forms/formChips';
import { buildFormContext } from '@/lib/forms/formContext';
import type { FormSpec } from '@/lib/forms/formSpec';
import type { RichGraph } from '@/lib/richGraphSchema';
import type { ChatForms } from './types';

/**
 * The form workspace as the chat call sees it, from what the user picked when the request was sent. `undefined` when
 * the workspace is closed or the diagram has no User Task, so "forms" is one question for every later step.
 */
export function readForms(
  graph: RichGraph | null,
  stored: Readonly<Record<string, FormSpec>>,
  open: { openTaskId: string | null; fieldIds: readonly string[] } | null,
): ChatForms | undefined {
  if (!open || !graph) return undefined;
  const tasks = buildFormContext(graph).tasks;
  const task = tasks.find((item) => item.id === open.openTaskId);
  if (!task) return undefined;
  const chips = formFieldChips(stored[task.id], open.fieldIds, task.name);
  return { openTaskId: task.id, fieldIds: chips.map((chip) => chip.id), fieldLabels: chips.map((chip) => chip.label) };
}
