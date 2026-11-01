import type { ExecutionTarget } from '@/lib/bpmnModdle';
import { listDecisions, type CatalogDecision } from '@/features/dmn/decisionCatalog';
import { useDmnStore } from '@/features/dmn/dmnStore';
import type { DiagramTarget } from '@/features/bpmn/canvasSync';
import { linkDecision } from '@/lib/dmn/decisionLink';
import { loadDmn, pushDmnSnapshot } from '@/lib/dmn/dmnStorage';
import type { RouteDecision } from '@/lib/routing/routeRequest';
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

const BRT = 'bpmn:BusinessRuleTask';

// Names match when only case, spacing and punctuation differ.
const norm = (text: string) => text.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

interface Pair {
  taskId: string;
  decision: CatalogDecision;
}

/**
 * Which new decision goes to which Business Rule Task. The router's steps pair a decision (by name) with its task
 * (by id, else by name). Without steps the one task the user selected takes the one decision that was made.
 */
function pairLinks(graph: RichGraph, created: CatalogDecision[], steps: RouteDecision[], brtId: string | undefined): Pair[] {
  const tasks = graph.elements.filter((element) => element.type === BRT);
  const pairs: Pair[] = [];
  const taken = new Set<string>();
  const used = new Set<string>();
  for (const step of steps) {
    const decision =
      created.find((item) => !used.has(item.id) && norm(item.name) === norm(step.name)) ??
      (created.length === 1 && steps.length === 1 ? created[0] : undefined);
    const task =
      (step.brtId ? tasks.find((candidate) => candidate.id === step.brtId) : undefined) ??
      tasks.find((candidate) => !taken.has(candidate.id) && norm(candidate.name) === norm(step.name));
    if (!decision || !task || taken.has(task.id) || used.has(decision.id)) continue;
    pairs.push({ taskId: task.id, decision });
    taken.add(task.id);
    used.add(decision.id);
  }
  if (pairs.length === 0 && brtId && created.length === 1 && tasks.some((task) => task.id === brtId)) {
    pairs.push({ taskId: brtId, decision: created[0] });
  }
  return pairs;
}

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
  const { result, brtId, steps = [] } = outcome;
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
  // The table shows the rows the AI wrote or changed until the user edits it.
  store.setChangedRules([...new Set([...result.created.filter((item) => item.kind === 'rule').map((item) => item.id), ...result.changed.rules])]);

  const lines = [result.summary || t('dmn.chat.done')];
  if (result.unsupported) lines.push(result.unsupported);

  // The tasks that call a new decision: the one task the user selected, or the ones the router named.
  const made = new Set(createdDecisions);
  const pairs = graph
    ? pairLinks(graph, listDecisions(result.xml).filter((item) => made.has(item.id)), steps, brtId)
    : [];
  if (graph && pairs.length > 0) {
    let next = graph;
    const linked: string[] = [];
    for (const { taskId, decision } of pairs) {
      const name = graph.elements.find((element) => element.id === taskId)?.name.trim() || taskId;
      const link = linkDecision(next, taskId, { decisionId: decision.id, decision });
      if (link.ok) {
        next = link.graph;
        linked.push(name);
      } else {
        lines.push(t(link.reason === 'has-implementation' ? 'dmn.chat.notLinked' : 'dmn.tab.failed', { task: name }));
      }
    }
    if (linked.length > 0) {
      try {
        await replaceDiagram(next, t('snapshot.beforeDecision', { name: linked.join(', ') }), undefined, { keepPositions: true });
        for (const name of linked) lines.push(t('dmn.chat.linked', { task: name }));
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
