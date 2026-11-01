import { currentDmnTarget } from '@/features/dmn/dmnStore';
import { recordDiagnostic } from '@/lib/diagnostics';
import { flat } from '@/lib/promptText';
import type { RouteDecision } from '@/lib/routing/routeRequest';
import type { RichGraph } from '@/lib/richGraphSchema';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n';
import { applyDecisions } from './applyDecisions';
import { changeDecisionsOutcome } from './runModel';
import type { ChatDecisions, SubmitContext } from './types';

type ReplaceDiagram = Parameters<typeof applyDecisions>[1]['replaceDiagram'];

/** The names as the user and the model read them: one line each, in quotes. */
export const stepNames = (steps: readonly RouteDecision[]): string =>
  steps.map((step) => `"${flat(step.name).replace(/"/g, "'")}"`).join('; ');

/**
 * The second commit of "both": the diagram is stored, now the decisions it calls are written and linked to their
 * Business Rule Tasks (by id, else by name). If anything goes wrong the diagram stays as it is, the chat says so, and
 * `offer` puts the offer card up, so the user can ask for the decisions again. Returns whether the decisions were stored.
 */
export async function runDecisionChain(
  ctx: SubmitContext,
  {
    prompt,
    steps,
    history,
    decisions,
    replaceDiagram,
    offer,
  }: {
    // The user's request, in their words.
    prompt: string;
    steps: RouteDecision[];
    history: string[];
    // The decisions as they were when the request was sent.
    decisions: ChatDecisions;
    replaceDiagram: ReplaceDiagram;
    offer: (steps: RouteDecision[]) => void;
  },
): Promise<boolean> {
  const fail = (reason: string) => {
    recordDiagnostic('warn', 'Decision chain stopped', reason);
    if (!ctx.signal.aborted) {
      const text = t('dmn.chain.failed');
      ctx.updateMessages((prev) => [...prev, { role: 'assistant', display: text, payload: text }]);
    }
    offer(steps);
    return false;
  };
  try {
    // The diagram is stored now: a new one took the engine picked before it existed.
    const target = currentDmnTarget();
    const request = `Write these decisions as decision tables: ${stepNames(steps)}.\n\n${prompt}`;
    const outcome = await changeDecisionsOutcome(ctx, {
      prompt: request,
      history,
      decisions: { ...decisions, target },
      steps,
      withSelection: false,
    });
    if (outcome.kind !== 'decisions') return fail(outcome.kind);
    const graph: RichGraph | null = useAppStore.getState().richGraph;
    const applied = await applyDecisions(ctx, { outcome, baseXml: decisions.xml, target, graph, replaceDiagram });
    return applied.kind === 'applied' ? true : fail(applied.kind);
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
}
