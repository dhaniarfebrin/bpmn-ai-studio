import { startGeneration, targetsOf } from '@/features/forms/formsGenerate';
import { useFormsStore } from '@/features/forms/formsStore';
import { buildFormContext } from '@/lib/forms/formContext';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n';
import type { ApplyOutcome, ModelOutcome, SubmitContext } from './types';
import { postFormsReply } from './applyForms';

type Generate = Extract<ModelOutcome, { kind: 'forms-generate' }>;

/**
 * Writes forms for the tasks a request named, inside the chat request (the chat stays busy and Cancel works). The
 * result is the usual draft in the forms store: nothing is saved until the user chooses Apply in the workspace. The
 * graph is the one the Form tab reads, so the drafts match what it shows; the workspace is not opened, because that
 * would fold the chat away.
 */
export async function chatGenerateForms(ctx: SubmitContext, { outcome }: { outcome: Generate }): Promise<ApplyOutcome> {
  const forms = useFormsStore.getState();
  // A new generation would drop the draft that waits.
  if (forms.review !== null) {
    const first = forms.review.order[0];
    postFormsReply(ctx, t('forms.chat.reviewPending'), first ? { openForm: first, openFormReview: true } : {});
    return { kind: 'declined' };
  }
  const graph = useAppStore.getState().richGraph;
  const context = graph ? buildFormContext(graph) : null;
  // A task drawn by hand and not synced yet is not in this graph.
  if (!graph || !context || outcome.taskIds.some((id) => !context.taskIds.includes(id))) {
    postFormsReply(ctx, t('forms.chat.notReady'));
    return { kind: 'declined' };
  }
  const targets = targetsOf(graph, outcome.taskIds);
  if (targets.length === 0) {
    const locked = outcome.taskIds.map((id) => context.byId.get(id)?.name ?? '').filter(Boolean);
    postFormsReply(ctx, t('forms.chat.allLocked', { tasks: locked.join(', ') }));
    return { kind: 'declined' };
  }

  const result = await startGeneration({
    graph,
    taskIds: targets,
    model: ctx.model,
    lang: useAppStore.getState().locale,
    request: outcome.request,
    signal: ctx.signal,
    studioMessageId: ctx.studioMessageId,
    ownBusy: false,
  });
  if (ctx.signal.aborted) return { kind: 'cancelled' };

  const nameOf = (taskId: string) => context.byId.get(taskId)?.name ?? '';
  if (result.error) {
    postFormsReply(ctx, t('forms.chat.failed', { message: result.error }));
    return { kind: 'no-change' };
  }
  const lines: string[] = [];
  if (result.order.length > 0) {
    lines.push(t(result.order.length === 1 ? 'forms.chat.draftReady.one' : 'forms.chat.draftReady.other', { n: result.order.length }));
  } else {
    lines.push(t('forms.review.nothing'));
  }
  if (result.failed.length > 0) lines.push(t('forms.review.failedTasks', { tasks: result.failed.map((item) => nameOf(item.taskId)).join(', ') }));
  const skipped = [...result.skipped.map((item) => item.taskId), ...outcome.taskIds.filter((id) => !targets.includes(id))];
  if (skipped.length > 0) lines.push(t('forms.review.skippedLocked', { tasks: [...new Set(skipped)].map(nameOf).join(', ') }));
  const first = result.order[0];
  postFormsReply(ctx, lines.join('\n\n'), first ? { openForm: first, openFormReview: true } : {});
  if (first) ctx.notify({ kind: 'answer', title: lines[0]! });
  return first ? { kind: 'applied' } : { kind: 'no-change' };
}
