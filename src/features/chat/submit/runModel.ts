import {
  analyzeRichGraph,
  analyzeRichGraphFromImage,
  determineIntent,
  editRichGraph,
  explainRichGraph,
  proposeGraphOps,
  repairRichGraph,
} from '@/lib/llmTransport';
import { scrubReply } from '@/lib/disclosure';
import { FORM_RE, formTexts, formsChatBlock } from '@/lib/forms/formChatContext';
import { screenBlock } from '@/lib/screenContext';
import { withProcessPool } from '@/lib/richGraphBlackBox';
import { normalizeRichGraph } from '@/lib/richGraphNormalize';
import { applyGraphEditPlan } from '@/lib/richGraphOps';
import { discardHeldEngineLossy, holdEngineLossy } from '@/lib/engineLossy';
import { freezeOutOfScope, type EditScope } from '@/lib/editScope';
import { fillPlaceholders } from '@/lib/enginePlaceholders';
import { adoptPendingTarget } from '@/lib/engineTarget';
import { diffGraphs, sameEditableContent } from '@/lib/graphDiff';
import { recordDiagnostic } from '@/lib/diagnostics';
import { servedBy } from '@/lib/servedBy';
import { validateGraphSemantics } from '@/lib/semanticValidate';
import { classifyOpsFallback, describeOpsFallback, type OpsPhase } from '@/lib/opsFallback';
import type { RichGraph } from '@/lib/richGraphSchema';
import type { ResolvedSelection } from '@/lib/selectionContext';
import type { ImageAttachment } from '../imageAttachment';
import type { ChatMessage } from '../types';
import { ROUTER_TAIL_CHARS, ROUTER_TAIL_MESSAGES, conversationLines } from '../conversationContext';
import { t } from '@/i18n';
import type { ChatScreen, ModelOutcome, SubmitContext } from './types';

const QUESTION_RE =
  /\b(what|why|how|explain|describe|who|when|where|which|apa|mengapa|kenapa|bagaimana|jelaskan|siapa|kapan|di mana)\b/i;

// On an empty canvas a generic question word ("describe", "when", "apa") starts a description of a
// process to draw, so only a question mark or a question about the app itself counts.
const APP_QUESTION_RE =
  /\b(support|supports|supported|dukung|mendukung|export|ekspor|dmn|camunda|form builder|can i|can you|do you|does it|apakah|bisakah)\b/i;

// A request about a form ("add a field", "buatkan form") is never a diagram edit on its own: the router decides.
function looksLikeQuestion(prompt: string, hasDiagram: boolean): boolean {
  if (prompt.includes('?')) return true;
  return hasDiagram ? QUESTION_RE.test(prompt) || FORM_RE.test(prompt) : APP_QUESTION_RE.test(prompt);
}

function semanticErrors(graph: RichGraph) {
  return validateGraphSemantics(normalizeRichGraph(graph).graph).filter(
    (issue) => issue.severity === 'error',
  );
}

// Records why the ops route fell back. Instrumentation only: it must never change the fallback.
function recordOpsFallback(err: unknown, phase: OpsPhase, baseGraph: RichGraph, model: string): void {
  try {
    const baseIssues = semanticErrors(baseGraph).map((issue) => issue.message);
    const cls = classifyOpsFallback(err, phase, baseIssues);
    recordDiagnostic('warn', 'Ops fallback', `${describeOpsFallback(cls, err)} [${servedBy(model)}]`);
  } catch {
    // Diagnostics are best-effort.
  }
}

// One bounded repair pass when deterministic validation would block the
// render. The error text is fed back verbatim; a second failure falls
// through to the normal blocker so the user sees the real issue.
async function repairIfInvalid(
  ctx: SubmitContext,
  graph: RichGraph,
  prompt: string,
): Promise<RichGraph> {
  const errors = semanticErrors(graph);
  if (errors.length === 0) return graph;
  ctx.holdStatus(t('chat.progressRepair'));
  try {
    return await repairRichGraph(
      graph,
      errors.map((issue) => issue.message),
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

// Change one thing, freeze the rest: the plan's own scope decides what a
// full-graph reply may change. When freezing would leave no change at all,
// the scope missed the requested change, so the raw reply wins.
function freezeOrSkip(
  base: RichGraph,
  raw: RichGraph,
  scope: EditScope | undefined,
): { graph: RichGraph; frozen: string[]; skipped?: true } {
  const out = freezeOutOfScope(base, raw, scope, base.meta.lockedNames ?? []);
  if (out.frozen.length === 0) return out;
  // The same "nothing changed" test as applyResult: an unrendered in-scope
  // change (a goal, a role) still counts.
  const diff = diffGraphs(base, out.graph);
  if (diff.ops.length === 0 && !diff.containersChanged && sameEditableContent(base, out.graph)) {
    recordDiagnostic('warn', 'Freeze skipped', `scope incomplete: ${out.frozen.join(', ')}`);
    return { graph: raw, frozen: [], skipped: true };
  }
  recordDiagnostic('info', 'Freeze guard', out.frozen.join(', '));
  return out;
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
  return { kind: 'image', graph: adoptPendingTarget(generated) };
}

// Text the user wrote into the diagram: a term inside it is not an internal leak.
function graphNames(graph: RichGraph | null): string[] {
  if (!graph) return [];
  const named = [graph.process, ...graph.elements, ...(graph.lanes ?? []), ...(graph.pools ?? [])].map((item) => item.name);
  const written = [...graph.flows.map((flow) => flow.label), ...graph.elements.map((element) => element.text)];
  return [...named, ...written].filter((text): text is string => typeof text === 'string');
}

// Every word the model wrote for the user passes the disclosure filter before anything stores or shows it.
function scrubOutcome(outcome: ModelOutcome, baseGraph: RichGraph | null, extraNames: string[] = []): ModelOutcome {
  const scrub = (text: string, graph: RichGraph | null = null) =>
    scrubReply(text, [...graphNames(baseGraph), ...graphNames(graph), ...extraNames]);
  switch (outcome.kind) {
    case 'answer':
      return { ...outcome, text: scrub(outcome.text) };
    case 'clarify':
      return { ...outcome, question: scrub(outcome.question), options: outcome.options.map((option) => scrub(option)) };
    case 'graph':
    case 'image':
      return { ...outcome, graph: { ...outcome.graph, description: scrub(outcome.graph.description, outcome.graph) } };
    default:
      return outcome;
  }
}

// The [SCREEN] and [FORMS] blocks of an answer call; nothing when there is no diagram or no screen state.
function screenContext(
  graph: RichGraph | null,
  screen: ChatScreen | undefined,
  selection: ResolvedSelection | undefined,
  prompt: string,
): string {
  if (!graph || !screen) return '';
  return [
    screenBlock({ graph, diagramName: screen.diagramName, warnings: screen.warnings }),
    formsChatBlock({ graph, stored: screen.forms, reviewIds: screen.reviewIds, selection, prompt }),
  ]
    .filter(Boolean)
    .join('\n\n');
}

// All model calls for one prompt: image draft, question answer, or
// edit/generate plus one repair pass. Applies nothing.
export async function runModel(
  ctx: SubmitContext,
  args: Parameters<typeof runModelRaw>[1],
): Promise<ModelOutcome> {
  // Form labels are the user's text too: a label such as "Rich graph id" stays as written.
  return scrubOutcome(await runModelRaw(ctx, args), args.baseGraph, formTexts(args.screen?.forms.forms ?? {}));
}

async function runModelRaw(
  ctx: SubmitContext,
  {
    prompt,
    image,
    baseGraph,
    chat = [],
    selection,
    screen,
  }: {
    prompt: string;
    image: ImageAttachment | null;
    baseGraph: RichGraph | null;
    // The conversation before this prompt; the model gets it as [HISTORY].
    chat?: ChatMessage[];
    // What the user selected on the canvas, resolved against `baseGraph`; the edit and answer calls get it as [SELECTION].
    selection?: ResolvedSelection;
    // What else the user sees (name, warnings, forms); only the answer call gets it.
    screen?: ChatScreen;
  },
): Promise<ModelOutcome> {
  // Engine data an earlier, unapplied edit dropped is not this edit's to report.
  discardHeldEngineLossy();
  if (image) return draftFromImage(ctx, prompt, image, baseGraph !== null);
  const history = conversationLines(chat, prompt);

  // Questions about an existing diagram should not mutate it, and a question on an empty canvas
  // ("does it support DMN?") is not a request to draw one. Only route question-shaped prompts
  // through the classifier, so edit commands keep their single model call.
  let intent: 'modify' | 'talk' = 'modify';
  if (looksLikeQuestion(prompt, baseGraph !== null)) {
    try {
      intent = await determineIntent(prompt, baseGraph, ctx.model, {
        signal: ctx.signal,
        history: conversationLines(chat, prompt, {
          budget: ROUTER_TAIL_CHARS,
          maxLines: ROUTER_TAIL_MESSAGES,
        }),
        selection,
      });
    } catch (err) {
      if (ctx.signal.aborted) throw err;
      // Router failure must not block the edit path.
    }
  }
  if (intent === 'talk') {
    const answer = await explainRichGraph(baseGraph, prompt, ctx.model, {
      signal: ctx.signal,
      history,
      selection,
      context: screenContext(baseGraph, screen, selection, prompt),
    });
    if (ctx.signal.aborted) return { kind: 'cancelled' };
    return { kind: 'answer', text: answer };
  }

  const fullEdit = () =>
    editRichGraph(baseGraph as RichGraph, prompt, ctx.model, {
      signal: ctx.signal,
      onProgress: ctx.onProgress,
      history,
      selection,
    });

  let result: RichGraph;
  let frozen: string[] = [];
  let scope: EditScope | undefined;
  if (!baseGraph) {
    result = await analyzeRichGraph(prompt, ctx.model, {
      signal: ctx.signal,
      onProgress: ctx.onProgress,
    });
  } else {
    let phase: OpsPhase = 'propose';
    try {
      const plan = await proposeGraphOps(baseGraph, prompt, ctx.model, {
        signal: ctx.signal,
        history,
        selection,
      });
      if (plan.clarify) {
        if (ctx.signal.aborted) return { kind: 'cancelled' };
        return { kind: 'clarify', ...plan.clarify };
      }
      if (plan.needsFullGraph) {
        // No scope, no freezing.
        phase = 'full';
        const out = freezeOrSkip(baseGraph, await fullEdit(), plan.scope);
        ({ graph: result, frozen } = out);
        // A skipped freeze means the scope is wrong; do not apply it to the repair either.
        if (!out.skipped) scope = plan.scope;
      } else {
        phase = 'apply';
        result = applyGraphEditPlan(baseGraph, plan, holdEngineLossy);
      }
    } catch (err) {
      if (ctx.signal.aborted) throw err;
      recordOpsFallback(err, phase, baseGraph, ctx.model);
      // Invalid ops, a structural request or a provider failure falls back
      // to the full-state edit path. The plan is never partially applied.
      result = await fullEdit();
    }
  }

  const repaired = await repairIfInvalid(ctx, result, prompt);
  if (repaired !== result && baseGraph && scope) {
    // The repair reply is a full graph too: hold it to the same scope.
    const again = freezeOrSkip(baseGraph, repaired, scope);
    if (
      again.frozen.length > 0 &&
      semanticErrors(again.graph).length > 0 &&
      semanticErrors(repaired).length === 0
    ) {
      // A valid diagram beats drift protection: keep the repair's fix.
      recordDiagnostic(
        'warn',
        'Freeze skipped',
        `repair needed out-of-scope changes: ${again.frozen.join(', ')}`,
      );
      frozen = [];
      result = repaired;
    } else {
      frozen = again.skipped ? [] : [...new Set([...frozen, ...again.frozen])];
      result = again.graph;
    }
  } else {
    result = repaired;
  }
  // Black boxes next to a process with no pool of its own: store that pool, as the ops path does,
  // so the canvas and the stored graph agree on it.
  result = withProcessPool(result);
  // A new diagram takes the engine picked before it existed. A Camunda diagram then gets the
  // placeholders its empty required fields need, in the graph the edit is verified against.
  if (!baseGraph) result = adoptPendingTarget(result);
  result = fillPlaceholders(result).graph;
  // The model never sees the canvas name locks (stripForEdit clears meta), so
  // carry them over from the base graph; applyResult stores result.meta.
  const lockedNames = baseGraph?.meta.lockedNames;
  if (lockedNames) result = { ...result, meta: { ...result.meta, lockedNames } };

  // A cancel can land after the last model call returned; apply nothing then.
  if (ctx.signal.aborted) return { kind: 'cancelled' };
  return frozen.length > 0
    ? { kind: 'graph', graph: result, frozen: frozen.length }
    : { kind: 'graph', graph: result };
}
