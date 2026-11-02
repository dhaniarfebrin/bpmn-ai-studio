import { commitExternal, editingLocked } from '@/features/forms/editor/formEditor';
import { useFormsStore } from '@/features/forms/formsStore';
import type { FormChange } from '@/lib/forms/formEditApply';
import { countFormSnapshots, loadForms, pushFormSnapshot, saveManyForms } from '@/lib/forms/formStorage';
import { t } from '@/i18n';
import type { ChatMessage, ChangeItem } from '../types';
import { NO_CHANGE_PAYLOAD } from '../conversationContext';
import { notChangedLines } from './formBatches';
import type { ApplyOutcome, ModelOutcome, SubmitContext } from './types';

type Applied = Extract<ModelOutcome, { kind: 'forms-change' }>;

// A reply and its buttons; the model sees `payload` as `[HISTORY]`.
export function postFormsReply(
  ctx: SubmitContext,
  text: string,
  extra: Partial<Pick<ChatMessage, 'changes' | 'openForm' | 'openFormReview'>> & { payload?: string } = {},
) {
  const { payload, ...rest } = extra;
  ctx.updateMessages((prev) => [...prev, { role: 'assistant', display: text, payload: payload ?? text, ...rest }]);
}

// The change list the reader sees, built by code from what changed.
function changeItems(changes: readonly FormChange[], taskName: (taskId: string) => string): ChangeItem[] {
  return changes.map((change) => {
    const params = { field: change.label ?? '', task: taskName(change.taskId) };
    switch (change.kind) {
      case 'added':
        return { kind: 'added', text: t('forms.chat.change.added', params) };
      case 'removed':
        return { kind: 'removed', text: t('forms.chat.change.removed', params) };
      case 'moved':
        return { kind: 'updated', text: t('forms.chat.change.moved', params) };
      case 'form':
        return { kind: 'updated', text: t('forms.chat.change.form', params) };
      default:
        return { kind: 'updated', text: t('forms.chat.change.updated', params) };
    }
  });
}

/**
 * Stores the forms the model changed, at once: a restore point ("Undo last AI forms"), one write for all forms, and
 * one undo step per form in the workspace. Refuses while a draft waits for review, and when a form changed while the
 * request ran. A form that was kept as it is was confirmed before the model call.
 */
export async function applyForms(ctx: SubmitContext, { outcome }: { outcome: Applied }): Promise<ApplyOutcome> {
  const { result, targets, notChanged = [] } = outcome;
  if (editingLocked()) {
    postFormsReply(ctx, t('forms.chat.reviewPending'), reviewButton());
    return { kind: 'declined' };
  }
  // The forms as storage has them now; the workspace saves each edit at once.
  const stored = loadForms().forms;
  const unchanged = targets.every((target) => JSON.stringify(stored[target.taskId]) === JSON.stringify(target.form));
  if (!unchanged) {
    postFormsReply(ctx, t('forms.chat.changedMeanwhile'));
    return { kind: 'declined' };
  }

  if (result.forms.length === 0) {
    const text = [result.summary || t('forms.chat.noChange'), ...notChangedLines(notChanged)].join('\n\n');
    ctx.updateMessages((prev) => [...prev, { role: 'assistant', display: text, payload: NO_CHANGE_PAYLOAD }]);
    ctx.notify({ kind: 'no-change', title: text });
    return { kind: 'no-change' };
  }

  const names = Object.fromEntries(targets.map((target) => [target.taskId, target.task]));
  const nameOf = (taskId: string) => names[taskId] ?? '';
  pushFormSnapshot(t('forms.chat.snapshot'));
  if (!saveManyForms(result.forms, Object.fromEntries(result.forms.map((form) => [form.taskId, nameOf(form.taskId)])))) {
    return { kind: 'failed', renderError: t('forms.editor.saveFailed') };
  }
  // Written; now the workspace shows it and its Undo takes it back. The store's own form is the step's start, so
  // earlier hand edits stay in the history. (`reloadForms` would replace every form object and drop all histories.)
  const store = useFormsStore.getState();
  for (const form of result.forms) {
    const read = targets.find((target) => target.taskId === form.taskId)?.form;
    const shown = store.forms[form.taskId];
    commitExternal(form.taskId, shown && JSON.stringify(shown) === JSON.stringify(read) ? shown : read, form);
  }
  useFormsStore.setState({ snapshotCount: countFormSnapshots() });

  const lines = [result.summary || t('forms.chat.done')];
  if (result.unsupported) lines.push(result.unsupported);
  for (const taskId of result.newForms) lines.push(t('forms.chat.newForm', { task: nameOf(taskId) }));
  if (result.touchedProtected.length > 0) {
    const labels = [...new Set(result.touchedProtected.map((field) => field.label))];
    lines.push(t('forms.chat.touchedEdited', { fields: labels.join(', ') }));
  }
  if (result.issues.length > 0) {
    lines.push(t(result.issues.length === 1 ? 'forms.chat.issues.one' : 'forms.chat.issues.other', { n: result.issues.length }));
  }
  lines.push(...notChangedLines(notChanged));
  const changes = changeItems(result.changes, nameOf);
  const text = lines.join('\n\n');
  postFormsReply(ctx, text, {
    ...(changes.length > 0 && { changes }),
    openForm: result.forms[0]!.taskId,
    payload: [text, ...changes.map((change) => change.text)].join('\n'),
  });
  ctx.notify({ kind: 'answer', title: t('forms.chat.updated'), detail: result.summary || undefined });
  return { kind: 'applied' };
}

// The reply for a draft that waits: its button opens the review.
function reviewButton(): { openForm?: string; openFormReview?: boolean } {
  const first = useFormsStore.getState().review?.order[0];
  return first ? { openForm: first, openFormReview: true } : {};
}
