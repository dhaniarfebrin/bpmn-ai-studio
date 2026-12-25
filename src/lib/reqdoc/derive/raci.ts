import { assignIds, type IdRegistry } from '../ids';
import type { DocItem, DocLang, DocTable } from '../model';
import type { RaciFills } from '../reqdocRecord';
import { fill } from '../templates/text';
import { TASK_LIKE, type StepRef } from './graph';
import { RACI_TEXT } from './raci.text';

/**
 * The RACI matrix: one row per task. Responsible is the lane of the task; Accountable, Consulted and
 * Informed come from the analyst's fills (free text) and stay empty until filled. Two warnings, as
 * `confirm` lines of the section only: a task without Accountable, and a task with more than one.
 * Pure; the printed `RACI-nn` ids come from the registry, after every other kind.
 */

const clean = (text: string | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

/**
 * The names in an Accountable text, split on `,` `;` `/` and new lines. Heuristic: a `/` that is part of
 * one name ("HR/Finance") counts as two names.
 */
export function accountableNames(value: string | undefined): string[] {
  return (value ?? '')
    .split(/[,;/\n]/)
    .map((n) => n.trim())
    .filter(Boolean);
}

export interface RaciResult {
  items: DocItem[];
  table: DocTable | undefined;
  registry: IdRegistry;
}

/** Element ids of the tasks the matrix lists, in flow order. */
export const raciTaskIds = (steps: readonly StepRef[]): string[] =>
  steps.filter((s) => TASK_LIKE.has(s.type)).map((s) => s.id);

export function deriveRaci(
  lang: DocLang,
  steps: readonly StepRef[],
  fills: RaciFills | undefined,
  registry: IdRegistry
): RaciResult {
  const words = RACI_TEXT[lang];
  const tasks = steps.filter((s) => TASK_LIKE.has(s.type));
  const { registry: next, ids } = assignIds(
    registry,
    'RACI',
    tasks.map((s) => s.id)
  );
  if (tasks.length === 0) return { items: [], table: undefined, registry: next };

  const items: DocItem[] = [];
  const rows = tasks.map((task) => {
    const own = fills?.[task.id];
    const a = clean(own?.a);
    const names = accountableNames(own?.a);
    const name = clean(task.name) || words['text.unnamed'];
    const confirm = names.length !== 1;
    if (names.length === 0)
      items.push({ text: fill(words['warn.noAccountable'], { task: name }), refs: [task.id], status: 'confirm', origin: 'derived' });
    else if (names.length > 1)
      items.push({
        text: fill(words['warn.manyAccountable'], { task: name, names: names.join(', ') }),
        refs: [task.id],
        status: 'confirm',
        origin: 'derived',
      });
    return {
      cells: [ids.get(task.id) ?? '', name, task.lane ?? '', a, clean(own?.c), clean(own?.i)],
      status: confirm ? ('confirm' as const) : ('ok' as const),
      refs: [task.id],
    };
  });
  return {
    items,
    table: {
      after: 0,
      head: [
        words['col.id'],
        words['col.task'],
        words['col.responsible'],
        words['col.accountable'],
        words['col.consulted'],
        words['col.informed'],
      ],
      code: [0],
      rows,
    },
    registry: next,
  };
}
