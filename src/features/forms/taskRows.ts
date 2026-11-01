import { useMemo } from 'react';
import type { RichGraph } from '@/lib/richGraphSchema';
import { useAppStore } from '@/store/useAppStore';
import { buildFormContext, staleTaskIds, type FormContext } from '@/lib/forms/formContext';
import type { FormSpec } from '@/lib/forms/formSpec';
import { useFormsStore } from './formsStore';

export type FormStatus = 'none' | 'ai' | 'edited' | 'stale';

export interface TaskRow {
  id: string;
  name: string;
  lane?: string;
  /** 1-based position in flow order. */
  index: number;
  status: FormStatus;
  fieldCount: number;
  /** In a running generation: being written now, written but not reviewed yet, or still queued. */
  progress?: 'writing' | 'drafted' | 'queued';
}

/** Fields the user wrote or changed; a regenerate keeps these. */
export const editedFieldCount = (form: FormSpec): number =>
  form.fields.filter((f) => f.origin === 'user' || f.edited).length;

export function statusOf(form: FormSpec | undefined, stale: boolean): FormStatus {
  if (!form) return 'none';
  if (stale) return 'stale';
  // A form the user started blank, or emptied, is theirs even before it has a field of their own.
  return editedFieldCount(form) > 0 || form.fields.length === 0 ? 'edited' : 'ai';
}

/** Input fields of a form, not headings, dividers or notes. */
export const countFields = (form: FormSpec | undefined): number =>
  form
    ? form.fields.filter((f) => f.kind !== 'section' && f.kind !== 'divider' && f.kind !== 'info')
        .length
    : 0;

const contexts = new WeakMap<RichGraph, Map<string, FormContext>>();

/** The form context of a graph, built once per graph and language: several components read it at the same time. */
export function contextFor(graph: RichGraph, lang: string): FormContext {
  const byLang = contexts.get(graph) ?? new Map<string, FormContext>();
  contexts.set(graph, byLang);
  const known = byLang.get(lang);
  if (known) return known;
  const built = buildFormContext(graph, { lang });
  byLang.set(lang, built);
  return built;
}

/** The User Tasks of the open diagram in flow order with the status of their forms. */
export function useTaskRows(): { rows: TaskRow[]; ctx: FormContext | null } {
  const graph = useAppStore((s) => s.richGraph);
  const locale = useAppStore((s) => s.locale);
  const forms = useFormsStore((s) => s.forms);
  const gen = useFormsStore((s) => s.gen);
  const ctx = useMemo(
    () => (graph ? buildFormContext(graph, { lang: locale }) : null),
    [graph, locale]
  );
  const rows = useMemo(() => {
    if (!ctx) return [];
    const stale = new Set(staleTaskIds(ctx, forms));
    const writing = gen && !gen.error ? new Set(gen.taskIds) : null;
    const closed = new Set(gen?.draft.filter((d) => d.done).map((d) => d.taskId));
    const current = gen ? gen.taskIds.find((id) => !closed.has(id)) : undefined;
    return ctx.tasks.map((task): TaskRow => ({
      id: task.id,
      name: task.name,
      lane: task.lane,
      index: task.index,
      status: statusOf(forms[task.id], stale.has(task.id)),
      fieldCount: countFields(forms[task.id]),
      ...(writing?.has(task.id)
        ? {
            progress: closed.has(task.id)
              ? ('drafted' as const)
              : task.id === current
                ? ('writing' as const)
                : ('queued' as const),
          }
        : {}),
    }));
  }, [ctx, forms, gen]);
  return { rows, ctx };
}
