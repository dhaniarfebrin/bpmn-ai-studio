import {
  analyzeRichGraph,
  analyzeRichGraphFromImage,
  determineIntent,
  editRichGraph,
  explainRichGraph,
  proposeGraphOps,
  repairRichGraph,
} from '@/lib/llmTransport';
import { normalizeRichGraph } from '@/lib/richGraphNormalize';
import { applyGraphEditPlan } from '@/lib/richGraphOps';
import { validateGraphSemantics } from '@/lib/semanticValidate';
import type { RichGraph } from '@/lib/richGraphSchema';
import type { ImageAttachment } from '../imageAttachment';
import { t } from '@/i18n';
import type { ModelOutcome, SubmitContext } from './types';

const OPS_EDIT_ENABLED = import.meta.env.VITE_OPS_EDIT !== 'false';

const QUESTION_RE =
  /\b(what|why|how|explain|describe|who|when|where|which|apa|mengapa|kenapa|bagaimana|jelaskan|siapa|kapan|di mana)\b/i;

function looksLikeQuestion(prompt: string): boolean {
  return prompt.includes('?') || QUESTION_RE.test(prompt);
}

// One bounded repair pass when deterministic validation would block the
// render. The error text is fed back verbatim; a second failure falls
// through to the normal blocker so the user sees the real issue.
async function repairIfInvalid(
  ctx: SubmitContext,
  graph: RichGraph,
  prompt: string,
): Promise<RichGraph> {
  const semanticErrors = validateGraphSemantics(normalizeRichGraph(graph).graph).filter(
    (issue) => issue.severity === 'error',
  );
  if (semanticErrors.length === 0) return graph;
  ctx.holdStatus(t('chat.progressRepair'));
  try {
    return await repairRichGraph(
      graph,
      semanticErrors.map((issue) => issue.message),
      prompt,
      ctx.model,
      { signal: ctx.signal },
    );
  } catch (err) {
    if (ctx.signal.aborted) throw err;
    // Keep the original result; renderToModeler will show the errors.
    return graph;
  } finally {
    ctx.releaseStatus();
  }
}

// The image replaces the diagram, so it never goes through the edit path.
async function draftFromImage(
  ctx: SubmitContext,
  prompt: string,
  image: ImageAttachment,
  hasDiagram: boolean,
): Promise<ModelOutcome> {
  if (hasDiagram) {
    const ok = await ctx.requestConfirmation({
      title: t('dialog.image.title'),
      description: t('dialog.image.body'),
      details: [t('dialog.image.detail')],
      confirmLabel: t('dialog.image.confirm'),
      cancelLabel: t('common.keepCurrentDiagram'),
      destructive: true,
    });
    if (ctx.signal.aborted) return { kind: 'cancelled' };
    if (!ok) return { kind: 'image-declined' };
  }
  const drafted = await analyzeRichGraphFromImage(image, prompt, ctx.model, {
    signal: ctx.signal,
    onProgress: ctx.onProgress,
  });
  const generated = await repairIfInvalid(ctx, drafted, prompt);
  if (ctx.signal.aborted) return { kind: 'cancelled' };
  return { kind: 'image', graph: generated };
}

// All model calls for one prompt: image draft, question answer, or
// edit/generate plus one repair pass. Applies nothing.
export async function runModel(
  ctx: SubmitContext,
  { prompt, image, baseGraph }: { prompt: string; image: ImageAttachment | null; baseGraph: RichGraph | null },
): Promise<ModelOutcome> {
  if (image) return draftFromImage(ctx, prompt, image, baseGraph !== null);

  // Questions about an existing diagram should not mutate it. Only route
  // question-shaped prompts through the classifier, so edit commands keep
  // their single model call.
  let intent: 'modify' | 'talk' = 'modify';
  if (baseGraph && looksLikeQuestion(prompt)) {
    try {
      intent = await determineIntent(prompt, baseGraph, ctx.model, {
        signal: ctx.signal,
      });
    } catch (err) {
      if (ctx.signal.aborted) throw err;
      // Router failure must not block the edit path.
    }
  }
  if (intent === 'talk' && baseGraph) {
    const answer = await explainRichGraph(baseGraph, prompt, ctx.model, {
      signal: ctx.signal,
    });
    if (ctx.signal.aborted) return { kind: 'cancelled' };
    return { kind: 'answer', text: answer };
  }

  const fullEdit = () =>
    editRichGraph(baseGraph as RichGraph, prompt, ctx.model, {
      signal: ctx.signal,
      onProgress: ctx.onProgress,
    });

  let result: RichGraph;
  if (!baseGraph) {
    result = await analyzeRichGraph(prompt, ctx.model, {
      signal: ctx.signal,
      onProgress: ctx.onProgress,
    });
  } else if (OPS_EDIT_ENABLED) {
    try {
      const plan = await proposeGraphOps(baseGraph, prompt, ctx.model, {
        signal: ctx.signal,
      });
      result = plan.needsFullGraph
        ? await fullEdit()
        : applyGraphEditPlan(baseGraph, plan);
    } catch (err) {
      if (ctx.signal.aborted) throw err;
      // Invalid ops, a structural request or a provider failure falls back
      // to the full-state edit path. The plan is never partially applied.
      result = await fullEdit();
    }
  } else {
    result = await fullEdit();
  }

  result = await repairIfInvalid(ctx, result, prompt);

  // A cancel can land after the last model call returned; apply nothing then.
  if (ctx.signal.aborted) return { kind: 'cancelled' };
  return { kind: 'graph', graph: result };
}
