import type { ExecutionTarget } from '@/lib/bpmnModdle';
import { listDecisions } from '@/features/dmn/decisionCatalog';
import { useDmnStore } from '@/features/dmn/dmnStore';
import type { DiagramTarget } from '@/features/bpmn/canvasSync';
import { linkDecision } from '@/lib/dmn/decisionLink';
import { loadDmn, pushDmnSnapshot } from '@/lib/dmn/dmnStorage';
import { recordDiagnostic } from '@/lib/diagnostics';
import type { RichGraph } from '@/lib/richGraphSchema';
import { t } from '@/i18n';
import { NO_CHANGE_PAYLOAD } from '../conversationContext';
import type { ApplyOutcome, ModelOutcome, SubmitContext } from './types';

type ReplaceDiagram = (
  graph: RichGraph,
  label: string,
  target?: DiagramTarget,
  options?: { keepPositions?: boolean; snapshot?: boolean },
) => Promise<void>;

type Applied = Extract<ModelOutcome, { kind: 'decisions' }>;

// A reply and a restore point for what the AI did; the model sees the same text as `[HISTORY]`.
function post(ctx: SubmitContext, text: string, openDecision?: string) {
  ctx.updateMessages((prev) => [
    ...prev,
    { role: 'assistant', display: text, payload: text, ...(openDecision && { openDecision }) },
  ]);
}

/**
 * Stores the decisions the model changed. The previous file is kept for "Undo AI change" (the workspace's own AI
 * undo, apart from the diagram's), the workspace shows the change at once, and a new decision is linked to the one
 * Business Rule Task the user selected. Refuses when the decisions changed while the request ran.
 */
export async function applyDecisions(
  ctx: SubmitContext,
  {
    outcome,
    baseXml,
    target,
    graph,
    replaceDiagram,
  }: {
    outcome: Applied;
    // The decisions the request was made against.
    baseXml: string | null;
    target: ExecutionTarget;
    // The reconciled diagram, for the link.
    graph: RichGraph | null;
    replaceDiagram: ReplaceDiagram;
  },
): Promise<ApplyOutcome> {
  const { result, brtId } = outcome;
  const store = useDmnStore.getState();
  // Edits in the workspace that are not saved yet count as the current decisions.
  await store.api?.flush();
  if (ctx.signal.aborted) return { kind: 'cancelled' };
  if ((loadDmn()?.xml ?? null) !== baseXml) {
    post(ctx, t('dmn.chat.changedMeanwhile'));
    return { kind: 'declined' };
  }

  const createdDecisions = result.created.filter((item) => item.kind === 'decision').map((item) => item.id);
  const nothing =
    result.created.length === 0 &&
    result.removed.length === 0 &&
    Object.values(result.changed).every((ids) => ids.length === 0);
  if (nothing) {
    const text = result.summary || t('dmn.chat.noChange');
    ctx.updateMessages((prev) => [...prev, { role: 'assistant', display: text, payload: NO_CHANGE_PAYLOAD }]);
    ctx.notify({ kind: 'no-change', title: text });
    return { kind: 'no-change' };
  }

  const focusId = createdDecisions[0] ?? result.changed.decisions[0] ?? null;
  pushDmnSnapshot(t('dmn.chat.snapshot'));
  if (!store.replaceXml(result.xml, target, focusId)) return { kind: 'failed', renderError: t('dmn.import.notSaved') };

  const lines = [result.summary || t('dmn.chat.done')];
  if (result.unsupported) lines.push(result.unsupported);

  // One new decision and exactly one Business Rule Task selected: the task calls it.
  if (brtId && graph && createdDecisions.length === 1) {
    const task = graph.elements.find((element) => element.id === brtId);
    const name = task?.name.trim() || brtId;
    const decision = listDecisions(result.xml).find((item) => item.id === createdDecisions[0]);
    const link = linkDecision(graph, brtId, { decisionId: createdDecisions[0], decision });
    if (!link.ok) {
      lines.push(t(link.reason === 'has-implementation' ? 'dmn.chat.notLinked' : 'dmn.tab.failed', { task: name }));
    } else {
      try {
        await replaceDiagram(link.graph, t('snapshot.beforeDecision', { name }), undefined, { keepPositions: true });
        lines.push(t('dmn.chat.linked', { task: name }));
      } catch (err) {
        recordDiagnostic('error', 'Decision link failed', err instanceof Error ? err.message : String(err));
        lines.push(t('dmn.tab.failed'));
      }
    }
  }

  const problems = result.issues.filter((issue) => issue.severity === 'error').length;
  if (problems > 0) lines.push(t(problems === 1 ? 'dmn.chat.issues.one' : 'dmn.chat.issues.other', { n: problems }));

  const text = lines.join('\n\n');
  post(ctx, text, focusId ?? undefined);
  ctx.notify({ kind: 'answer', title: t('dmn.chat.updated'), detail: result.summary || undefined });
  return { kind: 'applied' };
}
