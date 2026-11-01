import { tasksNamedIn } from '@/lib/forms/formChatContext';
import { normalizeTaskName } from '@/lib/forms/formStorage';
import type { FormSpec } from '@/lib/forms/formSpec';
import type { RouteForm } from '@/lib/routing/routeRequest';

export interface TargetTask {
  id: string;
  name: string;
}

export interface TargetInput {
  /** The User Tasks of the diagram, in flow order. */
  tasks: readonly TargetTask[];
  stored: Readonly<Record<string, FormSpec>>;
  prompt: string;
  /** What the router read from the request. */
  route: RouteForm;
  /** User Tasks among the canvas selection. */
  selectedTaskIds: readonly string[];
  /** The form workspace, when it is open. */
  workspace?: { openTaskId: string | null; fieldIds: readonly string[] };
}

export type FormTargets =
  | { kind: 'tasks'; taskIds: string[] }
  // Nothing says which task: the reply asks, with these names (empty when no User Task has a name).
  | { kind: 'clarify'; options: string[] };

const MAX_CLARIFY_OPTIONS = 4;

// A name the router copied from the context: the same name first, else a task whose name contains it (or the reverse).
function byRoutedName(tasks: readonly TargetTask[], names: readonly string[]): string[] {
  const found = new Set<string>();
  for (const name of names) {
    const wanted = normalizeTaskName(name);
    if (!wanted) continue;
    const exact = tasks.filter((task) => normalizeTaskName(task.name) === wanted);
    const close = tasks.filter((task) => {
      const have = normalizeTaskName(task.name);
      return have !== '' && (have.includes(wanted) || wanted.includes(have));
    });
    for (const task of exact.length > 0 ? exact : close) found.add(task.id);
  }
  return tasks.filter((task) => found.has(task.id)).map((task) => task.id);
}

// "All": a create means the tasks without a form (every unlocked one when all have a form); a change means the tasks with one.
function allTasks(tasks: readonly TargetTask[], stored: TargetInput['stored'], action: RouteForm['action']): string[] {
  if (action === 'change') return tasks.filter((task) => stored[task.id]).map((task) => task.id);
  const bare = tasks.filter((task) => !stored[task.id]);
  return (bare.length > 0 ? bare : tasks.filter((task) => !stored[task.id]?.meta.locked)).map((task) => task.id);
}

/**
 * Which User Tasks a form request is about, by code and without a model call. The first rule that finds a task wins,
 * like a named item wins over a selection: the names the router copied, names in the prompt, "all", a picked field,
 * a selected User Task, the open form, the only User Task. Otherwise the reply asks which one.
 */
export function resolveFormTargets({ tasks, stored, prompt, route, selectedTaskIds, workspace }: TargetInput): FormTargets {
  const known = new Set(tasks.map((task) => task.id));
  const picked = (ids: readonly string[]): FormTargets | null => {
    const taskIds = ids.filter((id) => known.has(id));
    return taskIds.length > 0 ? { kind: 'tasks', taskIds } : null;
  };
  return (
    picked(byRoutedName(tasks, route.tasks)) ??
    picked(tasksNamedIn(tasks, prompt).map((task) => task.id)) ??
    (route.all ? picked(allTasks(tasks, stored, route.action)) : null) ??
    (workspace && workspace.fieldIds.length > 0 && workspace.openTaskId ? picked([workspace.openTaskId]) : null) ??
    picked(selectedTaskIds) ??
    (workspace?.openTaskId ? picked([workspace.openTaskId]) : null) ??
    (tasks.length === 1 ? picked([tasks[0]!.id]) : null) ?? {
      kind: 'clarify',
      options: tasks
        .map((task) => task.name.trim())
        .filter(Boolean)
        .slice(0, MAX_CLARIFY_OPTIONS),
    }
  );
}
