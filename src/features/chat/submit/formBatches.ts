import type { EditTarget } from '@/lib/forms/formEditApply';
import type { FormChangeResult } from '@/lib/forms/formEditTransport';
import type { FormSpec } from '@/lib/forms/formSpec';
import { t } from '@/i18n';

// One change call carries at most this many forms, and the forms it sends stay under this size.
export const MAX_CHANGE_FORMS = 5;
export const MAX_CHANGE_CHARS = 12000;
// One request runs at most this many change calls, so a runaway request cannot cost without end.
export const MAX_BATCHES = 4;

type Applied = Extract<FormChangeResult, { kind: 'applied' }>;

/** A form the request did not change, with the reason in words for the user. */
export interface NotChanged {
  taskId: string;
  task: string;
  reason: string;
}

/**
 * Splits the forms into change calls in order, each form whole: at most `MAX_CHANGE_FORMS` forms and `MAX_CHANGE_CHARS`
 * characters of view per call. A form too large for a call alone is returned in `tooBig`. `charsOf` measures what the
 * model would read for the forms.
 */
export function splitBatches(
  targets: readonly EditTarget[],
  charsOf: (batch: readonly EditTarget[]) => number,
): { batches: EditTarget[][]; tooBig: EditTarget[] } {
  const batches: EditTarget[][] = [];
  const tooBig: EditTarget[] = [];
  let current: EditTarget[] = [];
  for (const target of targets) {
    if (charsOf([target]) > MAX_CHANGE_CHARS) {
      tooBig.push(target);
      continue;
    }
    if (current.length > 0 && (current.length >= MAX_CHANGE_FORMS || charsOf([...current, target]) > MAX_CHANGE_CHARS)) {
      batches.push(current);
      current = [];
    }
    current.push(target);
  }
  if (current.length > 0) batches.push(current);
  return { batches, tooBig };
}

/** The results of the batches that applied, as the one result of the request. */
export function mergeApplied(results: readonly Applied[]): Applied {
  const unsupported = results.flatMap((result) => (result.unsupported ? [result.unsupported] : []));
  return {
    kind: 'applied',
    forms: results.flatMap((result) => result.forms),
    summary: results
      .map((result) => result.summary)
      .filter(Boolean)
      .join(' '),
    changes: results.flatMap((result) => result.changes),
    touchedProtected: results.flatMap((result) => result.touchedProtected),
    newForms: results.flatMap((result) => result.newForms),
    issues: results.flatMap((result) => result.issues),
    repairs: results.flatMap((result) => result.repairs),
    corrected: results.some((result) => result.corrected),
    ...(unsupported.length > 0 && { unsupported: unsupported.join(' ') }),
  };
}

/** The stored forms the cross-form checks read for one batch: every form but the batch's, with earlier batches' changes in. */
export function otherFormsFor(
  stored: Readonly<Record<string, FormSpec>>,
  changed: readonly FormSpec[],
  batch: readonly EditTarget[],
): FormSpec[] {
  const now = { ...stored, ...Object.fromEntries(changed.map((form) => [form.taskId, form])) };
  const inBatch = new Set(batch.map((target) => target.taskId));
  return Object.values(now).filter((form) => !inBatch.has(form.taskId));
}

/** The reply lines for the forms the request left alone: the tasks that share a reason, then the reason. */
export function notChangedLines(notChanged: readonly NotChanged[]): string[] {
  const byReason = new Map<string, string[]>();
  for (const item of notChanged) byReason.set(item.reason, [...(byReason.get(item.reason) ?? []), item.task]);
  return [...byReason].map(([reason, tasks]) => t('forms.chat.notChanged', { tasks: tasks.join(', '), reason }));
}

export const notChangedText = (notChanged: readonly NotChanged[]) => notChangedLines(notChanged).join('\n\n');
