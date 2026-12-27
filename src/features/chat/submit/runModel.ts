import {
  analyzeRichGraph,
  analyzeRichGraphFromImage,
  determineIntent,
  editRichGraph,
  explainRichGraph,
  hasProcessSubject,
  interviewQuestion,
  isConcreteRequest,
  outlineNewDiagram,
  proposeGraphOps,
  repairRichGraph,
  routeModelRequest,
} from '@/lib/llmTransport';
import { DmnChangeError, dmnChangeMessage } from '@/lib/dmn/dmnChangeError';
import { ROUTE_FALLBACK, shouldRoute, type RouteDecision, type RouteForm, type RouteKind } from '@/lib/routing/routeRequest';
import { formSignals } from '@/lib/routing/formSignals';
import type { StickyRoute } from '@/lib/routing/stickyRoute';
import { scrubReply } from '@/lib/disclosure';
import { formTexts, formsChatBlock } from '@/lib/forms/formChatContext';
import { buildFormContext, type TaskContext } from '@/lib/forms/formContext';
import { FormChangeError, formChangeMessage } from '@/lib/forms/formEditError';
import type { FormChangeResult } from '@/lib/forms/formEditTransport';
import type { EditTarget } from '@/lib/forms/formEditApply';
import { screenBlock } from '@/lib/screenContext';
import { withProcessPool } from '@/lib/richGraphBlackBox';
import { decisionsInStepLane } from '@/lib/decisionCheck';
import { normalizeRichGraph } from '@/lib/richGraphNormalize';
import { applyGraphEditPlan } from '@/lib/richGraphOps';
import { discardHeldEngineLossy, holdEngineLossy } from '@/lib/engineLossy';
import { freezeOutOfScope, type EditScope } from '@/lib/editScope';
import { fillPlaceholders } from '@/lib/enginePlaceholders';
import { adoptPendingTarget } from '@/lib/engineTarget';
import { diffGraphs, sameEditableContent } from '@/lib/graphDiff';
import { recordDiagnostic } from '@/lib/diagnostics';
import { servedBy } from '@/lib/servedBy';
import { useAppStore } from '@/store/useAppStore';
import { validateGraphSemantics } from '@/lib/semanticValidate';
import { stepsNeverReached, stepsSplitting } from '@/lib/graphTopology';
import { classifyOpsFallback, describeOpsFallback, type OpsPhase } from '@/lib/opsFallback';
import type { RichGraph } from '@/lib/richGraphSchema';
import type { ResolvedSelection } from '@/lib/selectionContext';
import type { ImageAttachment } from '../imageAttachment';
import type { ChatMessage } from '../types';
import { ROUTER_TAIL_CHARS, ROUTER_TAIL_MESSAGES, conversationLines, stickyRouteOf } from '../conversationContext';
import { reqdocRequest } from '@/lib/routing/reqdocSignals';
import { t, type MessageKey } from '@/i18n';
import { isBareRequest, isShortPrompt } from '../bareRequest';
import {
  controlPick,
  digestOf,
  interviewRequest,
  interviewSummary,
  interviewTurn,
  nextSlot,
  type InterviewNext,
  type InterviewSlot,
} from '../interview';
import { outlineText, outlineTurn } from '../outline';
import {
  MAX_BATCHES,
  MAX_CHANGE_FORMS,
  mergeApplied,
  notChangedText,
  otherFormsFor,
  splitBatches,
  type NotChanged,
} from './formBatches';
import { resolveFormTargets } from './formTargets';
import { looksLikeQuestion, needsIntentCheck } from './questionShape';
import { parseFindings } from './findings';
import { parseSuggestions } from './suggestions';
import { visibleDraft } from './answerDraft';
import type { ChatDecisions, ChatForms, ChatScreen, ModelOutcome, SubmitContext } from './types';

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

// Steps the process never reaches, or that split with no gateway, each with what is wrong and how to mend it.
function flowFlaws(graph: RichGraph): Map<string, string> {
  const drawn = normalizeRichGraph(graph).graph;
  return new Map([
    ...stepsNeverReached(drawn).map((id): [string, string] => [
      `reach:${id}`,
      `${id} has no incoming sequence flow, so the process never reaches it. Connect it from the step before it, through a parallel split when it runs alongside other steps.`,
    ]),
    ...stepsSplitting(drawn).map((id): [string, string] => [
      `split:${id}`,
      `${id} has several outgoing sequence flows and no gateway, so all of them run at once. Give it one outgoing flow, to a gateway that takes over the others: an exclusive one named as a short question with a label on each outcome when only one applies, a parallel one when all do.`,
    ]),
  ]);
}

// One bounded repair pass when deterministic validation would block the
// render. The error text is fed back verbatim; a second failure falls
// through to the normal blocker so the user sees the real issue.
// `newDraft` (a new diagram from text): a step the process never reaches, or that splits with no gateway, is
// repaired too; validation allows both.
async function repairIfInvalid(
  ctx: SubmitContext,
  graph: RichGraph,
  prompt: string,
  newDraft = false,
): Promise<RichGraph> {
  const errors = semanticErrors(graph).map((issue) => issue.message);
  const flaws = newDraft ? [...flowFlaws(graph).values()] : [];
  if (errors.length === 0 && flaws.length === 0) return graph;
  ctx.holdStatus(t('chat.progressRepair'));
  try {
    const repaired = await repairRichGraph(graph, [...errors, ...flaws], prompt, ctx.model, {
      signal: ctx.signal,
      studioMessageId: ctx.studioMessageId,
    });
    // The draft could be drawn: a repair of such steps must not turn it into one that cannot.
    return errors.length === 0 && semanticErrors(repaired).length > 0 ? graph : repaired;
  } catch (err) {
    if (ctx.signal.aborted) throw err;
    // Keep the original result; renderToModeler will show the errors.
    return graph;
  } finally {
    ctx.releaseStatus();
  }
}

// An edit that itself left such a step gets one small follow-up edit; what was there before the edit stays. The edit is
// kept as it is when the follow-up declines, fails, removes something or leaves as many of these steps.
async function mendEdit(ctx: SubmitContext, base: RichGraph, edited: RichGraph, prompt: string): Promise<RichGraph> {
  const before = flowFlaws(base);
  const added = (graph: RichGraph) => [...flowFlaws(graph)].filter(([key]) => !before.has(key)).map(([, text]) => text);
  const flaws = added(edited);
  if (flaws.length === 0 || semanticErrors(edited).length > 0) return edited;
  ctx.holdStatus(t('chat.progressRepair'));
  try {
    const plan = await proposeGraphOps(
      edited,
      `This request was just applied to the diagram: ${prompt}\n\nIt left these steps broken:\n${flaws.map((flaw) => `- ${flaw}`).join('\n')}\n\nMend only these steps with the fewest operations. Remove no element and keep what the request asked for. If the request asked for exactly this result, answer {"talk": true}.`,
      ctx.model,
      { signal: ctx.signal, studioMessageId: ctx.studioMessageId },
    );
    if (!plan.ops?.length) return edited;
    const mended = applyGraphEditPlan(edited, plan, holdEngineLossy);
    const kept = new Set(mended.elements.map((element) => element.id));
    return edited.elements.every((element) => kept.has(element.id)) && added(mended).length < flaws.length ? mended : edited;
  } catch (err) {
    if (ctx.signal.aborted) throw err;
    return edited;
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
    studioMessageId: ctx.studioMessageId,
    onProgress: ctx.onProgress,
  });
  const generated = await repairIfInvalid(ctx, drafted, prompt);
  if (ctx.signal.aborted) return { kind: 'cancelled' };
  const graph = adoptPendingTarget(generated, useAppStore.getState().pendingTarget);
  return { kind: 'image', graph };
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
      return {
        ...outcome,
        text: scrub(outcome.text),
        ...(outcome.suggestions && { suggestions: outcome.suggestions.map((suggestion) => scrub(suggestion)) }),
        ...(outcome.findings && {
          findings: outcome.findings.map((finding) => ({ ...finding, problem: scrub(finding.problem), fix: scrub(finding.fix) })),
        }),
      };
    case 'clarify':
      return { ...outcome, question: scrub(outcome.question), options: outcome.options.map((option) => scrub(option)) };
    case 'graph':
    case 'image':
      return { ...outcome, graph: { ...outcome.graph, description: scrub(outcome.graph.description, outcome.graph) } };
    case 'decisions':
      return {
        ...outcome,
        result: {
          ...outcome.result,
          summary: scrub(outcome.result.summary),
          ...(outcome.result.unsupported !== undefined && { unsupported: scrub(outcome.result.unsupported) }),
        },
      };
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
  forms: ChatForms | undefined,
): string {
  if (!graph || !screen) return '';
  return [
    screenBlock({ graph, diagramName: screen.diagramName, warnings: screen.warnings }),
    formsChatBlock({
      graph,
      stored: screen.forms,
      reviewIds: screen.reviewIds,
      selection,
      focus: forms && { taskId: forms.openTaskId, fieldIds: forms.fieldIds },
      prompt,
    }),
  ]
    .filter(Boolean)
    .join('\n\n');
}

// The answer or question of a form or decisions turn carries its route, so a short follow-up continues it.
function tagRoute(outcome: ModelOutcome, route: StickyRoute): ModelOutcome {
  return outcome.kind === 'answer' || outcome.kind === 'clarify' ? { ...outcome, route } : outcome;
}

const BRT = 'bpmn:BusinessRuleTask';
const USER_TASK = 'bpmn:UserTask';

// The elements of one type among the selected canvas items.
function selectedIdsOfType(graph: RichGraph | null, selection: ResolvedSelection | undefined, type: string): string[] {
  if (!graph) return [];
  return (selection?.refs ?? []).flatMap((ref) =>
    ref.kind === 'element' && graph.elements.find((element) => element.id === ref.id)?.type === type ? [ref.id] : [],
  );
}

// The Business Rule Tasks among the selected canvas items.
const selectedBrtIds = (graph: RichGraph | null, selection: ResolvedSelection | undefined) =>
  selectedIdsOfType(graph, selection, BRT);

// The [DECISIONS] block of an answer call. Best-effort: an unreadable file means an answer without the block.
async function decisionsContext(decisions: ChatDecisions | undefined, prompt: string): Promise<string> {
  if (!decisions?.xml) return '';
  try {
    const [{ parseDmn }, { decisionsBlock }, { resolveDmnSelection }] = await Promise.all([
      import('@/lib/dmn/dmnModdle'),
      import('@/lib/dmn/dmnChatContext'),
      import('@/lib/dmn/dmnSelection'),
    ]);
    const { definitions } = await parseDmn(decisions.xml, decisions.target);
    return decisionsBlock({
      definitions,
      target: decisions.target,
      selection: decisions.workspaceOpen ? resolveDmnSelection(decisions.selectedIds, definitions, true) : undefined,
      prompt,
      usedBy: (id) => decisions.usedBy[id] ?? [],
    });
  } catch (err) {
    recordDiagnostic('warn', 'Decisions context skipped', err instanceof Error ? err.message : String(err));
    return '';
  }
}

// The router's decisions the diagram can use: a task id counts only when that Business Rule Task exists.
function usableSteps(graph: RichGraph | null, decisions: RouteDecision[]): RouteDecision[] {
  return decisions.map((step) => {
    const known = step.brtId !== undefined && graph?.elements.find((element) => element.id === step.brtId)?.type === BRT;
    return known ? step : { name: step.name };
  });
}

/**
 * A request about the decisions: one model call that returns the changed file. Applies nothing. `steps` are the
 * decisions the router named (new ones link to their tasks); `withSelection: false` is for the chain's second
 * commit, where what was picked in the workspace belongs to the request that is already done.
 */
export async function changeDecisionsOutcome(
  ctx: SubmitContext,
  {
    prompt,
    history,
    decisions,
    brtId,
    steps = [],
    withSelection = true,
  }: {
    prompt: string;
    history: string[];
    decisions: ChatDecisions | undefined;
    brtId?: string;
    steps?: RouteDecision[];
    withSelection?: boolean;
  },
): Promise<ModelOutcome> {
  const { changeDecisions } = await import('@/lib/dmn/dmnTransport');
  let result: Awaited<ReturnType<typeof changeDecisions>>;
  try {
    result = await changeDecisions({
      xml: decisions?.xml ?? null,
      target: decisions?.target ?? 'none',
      request: prompt,
      selection: withSelection && decisions?.workspaceOpen ? decisions.selectedIds : [],
      variables: decisions?.variables,
      history,
      name: decisions?.diagramName,
      model: ctx.model,
      signal: ctx.signal,
      studioMessageId: ctx.studioMessageId,
      onProgress: ctx.onProgress,
    });
  } catch (err) {
    if (err instanceof DmnChangeError) throw new Error(dmnChangeMessage(err), { cause: err });
    throw err;
  }
  if (ctx.signal.aborted) return { kind: 'cancelled' };
  if (result.kind === 'clarify') return { kind: 'clarify', question: result.question, options: result.options };
  if (result.kind === 'unsupported') return { kind: 'answer', text: result.reason };
  return { kind: 'decisions', result, ...(brtId ? { brtId } : {}), ...(steps.length > 0 ? { steps } : {}) };
}

/**
 * A request the router read as a form request to carry out: which User Tasks (by code), then either whole forms (a
 * draft for review, written by the caller) or one model call that changes fields. Applies nothing. Null when it cannot
 * be a form request (no diagram, no User Task, no task to name): the answer call takes it.
 */
async function formsOutcome(
  ctx: SubmitContext,
  {
    prompt,
    history,
    baseGraph,
    selection,
    screen,
    forms,
    route,
    tasks,
  }: {
    prompt: string;
    history: string[];
    baseGraph: RichGraph | null;
    selection: ResolvedSelection | undefined;
    screen: ChatScreen | undefined;
    forms: ChatForms | undefined;
    route: RouteForm;
    tasks: TaskContext[];
  },
): Promise<ModelOutcome | null> {
  if (!baseGraph || tasks.length === 0) return null;
  // A draft waits for Apply or Discard: neither a new draft nor a change may land on top of it.
  const pending = screen?.reviewIds[0];
  if (pending) return { kind: 'forms-blocked', text: t('forms.chat.reviewPending'), openForm: pending, review: true };
  const stored = screen?.forms.forms ?? {};
  const targets = resolveFormTargets({
    tasks,
    stored,
    prompt,
    route,
    selectedTaskIds: selectedIdsOfType(baseGraph, selection, USER_TASK),
    workspace: forms,
  });
  if (targets.kind === 'clarify') {
    return targets.options.length > 0 ? { kind: 'clarify', question: t('forms.chat.whichTask'), options: targets.options } : null;
  }
  if (route.action === 'create') return { kind: 'forms-generate', taskIds: targets.taskIds, request: prompt };

  // Over the per-call cap the forms go in batches, one call after the other; past the ceiling nothing runs.
  const ceiling = MAX_BATCHES * MAX_CHANGE_FORMS;
  if (targets.taskIds.length > ceiling) {
    return { kind: 'forms-blocked', text: t('forms.chat.tooMany', { n: targets.taskIds.length, max: ceiling }) };
  }
  const editTargets: EditTarget[] = targets.taskIds.flatMap((id) => {
    const task = tasks.find((item) => item.id === id);
    if (!task) return [];
    return [{ taskId: id, task: task.name, ...(task.lane ? { lane: task.lane } : {}), ...(stored[id] ? { form: stored[id] } : {}) }];
  });
  const taskNames = Object.fromEntries(tasks.map((task) => [task.id, task.name]));
  const [{ changeForms, formEditView }, { buildAliases }] = await Promise.all([
    import('@/lib/forms/formEditTransport'),
    import('@/lib/forms/formEditApply'),
  ]);
  const { batches, tooBig } = splitBatches(editTargets, (batch) => formEditView(batch, buildAliases(batch), taskNames).length);
  if (batches.length > MAX_BATCHES) {
    return { kind: 'forms-blocked', text: t('forms.chat.tooMany', { n: editTargets.length, max: ceiling }) };
  }
  const notChanged: NotChanged[] = [];
  const skip = (batch: readonly EditTarget[], reason: string) =>
    notChanged.push(...batch.map((target) => ({ taskId: target.taskId, task: target.task, reason })));
  skip(tooBig, t('forms.chat.tooBig'));
  if (batches.length === 0) return { kind: 'forms-blocked', text: notChangedText(notChanged) };
  // A form the user keeps as it is changes only when they say so: one question for the whole request.
  const locked = batches.flat().filter((target) => target.form?.meta.locked);
  if (locked.length > 0) {
    const ok = await ctx.requestConfirmation({
      title: t('forms.chat.lockedConfirm.title'),
      description: t('forms.chat.lockedConfirm.body', { tasks: locked.map((target) => target.task).join(', ') }),
      confirmLabel: t('forms.chat.lockedConfirm.confirm'),
      cancelLabel: t('forms.chat.lockedConfirm.cancel'),
    });
    if (ctx.signal.aborted) return { kind: 'cancelled' };
    if (!ok) return { kind: 'forms-blocked', text: t('forms.chat.keptLocked') };
  }

  const applied: Extract<FormChangeResult, { kind: 'applied' }>[] = [];
  // The first batch that did not apply: when none did, the request answers the way a single call would.
  let failure: Exclude<FormChangeResult, { kind: 'applied' }> | { kind: 'error'; error: unknown } | undefined;
  try {
    for (const [index, batch] of batches.entries()) {
      if (batches.length > 1) ctx.holdStatus(t('forms.chat.batch', { n: index + 1, total: batches.length }));
      let result: FormChangeResult;
      try {
        result = await changeForms({
          targets: batch,
          taskNames,
          request: prompt,
          selection: forms?.fieldIds,
          focusTaskId: forms?.openTaskId,
          history,
          ctx: buildFormContext(baseGraph),
          otherForms: otherFormsFor(stored, applied.flatMap((item) => item.forms), batch),
          model: ctx.model,
          signal: ctx.signal,
          studioMessageId: ctx.studioMessageId,
          onProgress: ctx.onProgress,
        });
      } catch (err) {
        if (ctx.signal.aborted) return { kind: 'cancelled' };
        const bad = err instanceof FormChangeError;
        // Nothing to keep yet: the error is the request's, as with one call. After a provider failure the next
        // batches would fail too: they stop, and the forms they hold are listed.
        if (!bad && applied.length === 0) throw err;
        failure ??= { kind: 'error', error: err };
        const reason = bad ? formChangeMessage(err) : err instanceof Error ? err.message : String(err);
        skip(bad ? batch : batches.slice(index).flat(), reason);
        if (!bad) break;
        continue;
      }
      if (ctx.signal.aborted) return { kind: 'cancelled' };
      if (result.kind === 'applied') {
        applied.push(result);
        continue;
      }
      failure ??= result;
      skip(batch, result.kind === 'clarify' ? result.question : result.reason);
    }
  } finally {
    if (batches.length > 1) ctx.releaseStatus();
  }
  if (applied.length === 0) {
    if (failure?.kind === 'clarify') return { kind: 'clarify', question: failure.question, options: failure.options };
    if (failure?.kind === 'unsupported') return { kind: 'answer', text: failure.reason };
    if (failure?.kind === 'error' && failure.error instanceof FormChangeError) {
      throw new Error(formChangeMessage(failure.error), { cause: failure.error });
    }
    throw failure?.kind === 'error' ? failure.error : new Error(notChangedText(notChanged));
  }
  return { kind: 'forms-change', result: mergeApplied(applied), targets: editTargets, ...(notChanged.length > 0 && { notChanged }) };
}

// All model calls for one prompt: image draft, question answer, or
// edit/generate plus one repair pass. Applies nothing.
export async function runModel(
  ctx: SubmitContext,
  args: Parameters<typeof runModelRaw>[1],
): Promise<ModelOutcome> {
  // Form labels are the user's text too: a label such as "Rich graph id" stays as written.
  const userTexts = [...formTexts(args.screen?.forms.forms ?? {}), ...(args.decisions?.names ?? [])];
  const { onAnswerText } = ctx;
  const keep = [...graphNames(args.baseGraph), ...userTexts];
  const shown = onAnswerText && {
    ...ctx,
    onAnswerText: (text: string) => {
      if (!ctx.signal.aborted) onAnswerText(visibleDraft(text, args.baseGraph, keep));
    },
  };
  return scrubOutcome(await runModelRaw(shown ?? ctx, args), args.baseGraph, userTexts);
}

// A question with four picks and nothing changed: what to draw (`bare`) or what to change (`vague`).
function askWhat(kind: 'bare' | 'vague'): ModelOutcome {
  return {
    kind: 'clarify',
    question: t(`chat.${kind}.question` as MessageKey),
    options: [1, 2, 3, 4].map((n) => t(`chat.${kind}.option${n}` as MessageKey)),
  };
}

// The question that follows an interview answer, or the closing summary. The model words it; any failure keeps the fixed
// question with no picks. Code adds the control pick and the stop hint, so the user always sees how to move on or stop.
async function interviewNext(
  ctx: SubmitContext,
  { slot, n, answer, graph }: { slot: InterviewSlot; n: number; answer: string; graph: RichGraph | null },
): Promise<InterviewNext> {
  const next = nextSlot(slot, answer, n);
  if (!next) return { kind: 'done', text: interviewSummary(graph) };
  const worded = await interviewQuestion(next, digestOf(graph), answer, ctx.model, { signal: ctx.signal, studioMessageId: ctx.studioMessageId });
  const names = graphNames(graph);
  const control = controlPick(next);
  const question = `${scrubReply(worded?.question ?? t(`interview.q.${next}` as MessageKey), names)}\n${t('interview.stopHint')}`;
  const options = [...(worded?.picks ?? []).map((pick) => scrubReply(pick, names)), ...(control ? [control] : [])];
  return { kind: 'question', question, options, state: { slot: next, n: n + 1 } };
}

// A longer request already describes the process.
const MAX_OUTLINE_WORDS = 60;

// What a new diagram will hold, shown before it is drawn. Null: draw at once (nothing to outline, or the call failed).
async function askOutline(ctx: SubmitContext, prompt: string): Promise<ModelOutcome | null> {
  ctx.holdStatus(t('chat.progressOutline'));
  try {
    const outline = await outlineNewDiagram(prompt, ctx.model, { signal: ctx.signal, studioMessageId: ctx.studioMessageId });
    if (!outline) return null;
    return {
      kind: 'clarify',
      question: `${t('outline.intro')}\n\n${outlineText(outline, t('outline.ifNo'))}`,
      options: [t('outline.draw'), t('outline.skip')],
      outline: { request: prompt, text: outlineText(outline) },
    };
  } finally {
    ctx.releaseStatus();
  }
}

// A diagram with content: more than the lone start event a fresh canvas holds.
const hasContent = (graph: RichGraph | null): graph is RichGraph =>
  graph !== null && (graph.elements.length > 1 || graph.elements.some((element) => element.type !== 'bpmn:StartEvent'));

async function runModelRaw(
  ctx: SubmitContext,
  {
    prompt,
    image,
    baseGraph,
    chat = [],
    selection,
    screen,
    decisions,
    decisionSteps,
    forms,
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
    // The stored decisions and the Decisions workspace; the router, the answer call and the decision change read it.
    decisions?: ChatDecisions;
    // The offer card's retry: these decisions are written now, with no router call and no diagram edit.
    decisionSteps?: RouteDecision[];
    // The form workspace while it is open: the router, the answer call and the form change read it.
    forms?: ChatForms;
  },
): Promise<ModelOutcome> {
  // Engine data an earlier, unapplied edit dropped is not this edit's to report.
  discardHeldEngineLossy();
  // "make a PRD": answered by code, no model call; the reply carries the button.
  const reqdoc = image ? null : reqdocRequest(prompt);
  if (reqdoc) {
    return baseGraph ? { kind: 'reqdoc', template: reqdoc.template } : { kind: 'answer', text: t('reqdoc.chat.noDiagram') };
  }
  if (image) return draftFromImage(ctx, prompt, image, baseGraph !== null);
  // Interview mode: a start phrase on an empty canvas asks the first question (no model call); the answer to a question
  // goes straight to the edit path, past the router, the intent check and the bare and vague gates (a short answer such
  // as "Employee" would trip them). A prompt that asks to be interviewed is never an answer.
  const wantsInterview = interviewRequest(prompt);
  if (wantsInterview && !hasContent(baseGraph)) {
    return { kind: 'clarify', question: `${t('interview.q.topic')}\n${t('interview.stopHint')}`, options: [1, 2, 3, 4].map((n) => t(`chat.bare.option${n}` as MessageKey)), interview: { slot: 'topic', n: 1 } };
  }
  if (wantsInterview && hasContent(baseGraph)) return { kind: 'answer', text: t('interview.needsEmpty') };
  const interview = wantsInterview ? null : interviewTurn(chat, prompt);
  if (interview?.kind === 'stop') return { kind: 'answer', text: interviewSummary(baseGraph) };
  // An answer with nothing to change (the topic, a control pick): only the next question.
  if (interview && interview.request === null) {
    const next = await interviewNext(ctx, { ...interview, answer: prompt.trim(), graph: baseGraph });
    if (ctx.signal.aborted) return { kind: 'cancelled' };
    return next.kind === 'done'
      ? { kind: 'answer', text: next.text }
      : { kind: 'clarify', question: next.question, options: next.options, interview: next.state };
  }
  // An answer to an outline on an empty canvas is drawn: like an interview answer, it skips the router, the intent
  // check and the bare and vague gates.
  const outlined = !baseGraph && !interview ? outlineTurn(chat, prompt) : null;
  // What the edit gets: the composed request of an interview or outline answer, else what the user typed.
  const editRequest = interview?.request ?? outlined ?? prompt;
  // No subject to draw: ask what, with picks, instead of guessing. A word list decides the plain cases with no model
  // call; a short prompt it does not catch ("bikinin yang bagus") takes one small subject check. The check fails open.
  if (!interview && outlined === null && !baseGraph && !decisions?.workspaceOpen && forms === undefined) {
    // A question ("does it support DMN?") has no subject to draw by nature: it skips the check and keeps its own path.
    const noSubject = async () =>
      isShortPrompt(prompt) &&
      !looksLikeQuestion(prompt, false) &&
      !(await hasProcessSubject(prompt, ctx.model, { signal: ctx.signal, studioMessageId: ctx.studioMessageId }));
    if (isBareRequest(prompt) || (await noSubject())) {
      if (ctx.signal.aborted) return { kind: 'cancelled' };
      return askWhat('bare');
    }
  }
  const history = conversationLines(chat, prompt);
  if (decisionSteps && decisionSteps.length > 0) {
    return tagRoute(await changeDecisionsOutcome(ctx, { prompt, history, decisions, steps: usableSteps(baseGraph, decisionSteps) }), 'dmn');
  }

  // Questions about an existing diagram should not mutate it, and a question on an empty canvas
  // ("does it support DMN?") is not a request to draw one. A prompt with a signal for decisions, a Business Rule
  // Task selected, or the Decisions workspace open takes one router call, which also tells a diagram request from a
  // decisions request. Every other prompt keeps today's path: question-shaped ones go through the classifier,
  // edit commands keep their single model call.
  const questionShaped = looksLikeQuestion(prompt, baseGraph !== null);
  const brtIds = selectedBrtIds(baseGraph, selection);
  let userTasks: TaskContext[] | undefined;
  const tasksOf = () => (userTasks ??= baseGraph ? buildFormContext(baseGraph).tasks : []);
  let intent: 'modify' | 'talk' = 'modify';
  // The intent check said modify: the edit call may not answer `talk` (live eval: it never rescued an advice prompt and often hid an edit).
  // An interview answer is a confirmed edit too: the question already told the user what the answer does.
  let confirmedEdit = interview !== null;
  let kind: RouteKind = 'bpmn';
  let steps: RouteDecision[] = [];
  let formRoute: RouteForm | undefined;
  let routed = false;
  // The last reply was a form or decisions turn: a short follow-up goes to the router with that context.
  const previous = stickyRouteOf(chat, prompt);
  const stored = screen?.forms.forms ?? {};
  const selectedUserTasks = selectedIdsOfType(baseGraph, selection, USER_TASK);
  const signals = formSignals(prompt, {
    userTaskSelected: selectedUserTasks.length > 0,
    hasForms: tasksOf().some((task) => stored[task.id]),
  });
  const gate = {
    prompt,
    workspaceOpen: decisions?.workspaceOpen ?? false,
    selectionHasBrt: brtIds.length > 0,
    hasDecisions: Boolean(decisions?.xml),
    questionShaped,
    formWorkspaceOpen: forms !== undefined,
    formFieldsSelected: (forms?.fieldIds.length ?? 0) > 0,
    formSignal: signals.hit,
    sticky: previous,
  };
  // The gate opened on field words alone (no "form" word): if the router then fails, the prompt may be about
  // a form, so the diagram is not edited on a guess. A prompt that names a form keeps the edit fallback.
  const formSignalOnly = signals.hit && !signals.formTerm && !shouldRoute({ ...gate, formSignal: false });
  if (!interview && outlined === null && shouldRoute(gate)) {
    try {
      const route = await routeModelRequest(
        prompt,
        baseGraph,
        {
          workspaceOpen: decisions?.workspaceOpen ?? false,
          decisionNames: decisions?.names ?? [],
          selected: decisions?.workspaceOpen ? decisions.selectedLabels : (forms?.fieldLabels ?? []),
          ...(previous && { previous }),
          formWorkspace: { open: forms !== undefined, task: tasksOf().find((task) => task.id === forms?.openTaskId)?.name },
          userTasks: tasksOf().map((task) => ({
            name: task.name,
            form: stored[task.id] ? (stored[task.id]!.meta.locked ? 'form, kept as it is' : 'form') : 'no form',
          })),
        },
        ctx.model,
        {
          signal: ctx.signal,
          studioMessageId: ctx.studioMessageId,
          history: conversationLines(chat, prompt, { budget: ROUTER_TAIL_CHARS, maxLines: ROUTER_TAIL_MESSAGES }),
          selection,
        },
      );
      // An unreadable reply is a failed route: today's path decides.
      if (route && route !== ROUTE_FALLBACK) {
        routed = true;
        ({ intent, kind } = route);
        steps = usableSteps(baseGraph, route.decisions);
        formRoute = route.form;
      }
    } catch (err) {
      if (ctx.signal.aborted) throw err;
      // Router failure must not block the request.
    }
  }
  if (!routed && !interview && outlined === null && formSignalOnly) {
    // Editing the diagram on a guess could change tasks the user meant to leave alone: ask instead.
    const hint = tasksOf().find((task) => task.id === selectedUserTasks[0]) ?? tasksOf().find((task) => stored[task.id]);
    recordDiagnostic('info', 'Form request not routed', prompt.slice(0, 80));
    return { kind: 'answer', text: t('forms.chat.routeFailed', { task: hint?.name || t('forms.chat.thisTask') }) };
  }
  // On a diagram every prompt but a clear edit command is judged by the classifier first, so the word list does not
  // decide what the user may say; the edit call can still answer (`talk`) when the classifier says modify.
  if (!routed && !interview && outlined === null && needsIntentCheck(prompt, baseGraph !== null)) {
    try {
      intent = await determineIntent(prompt, baseGraph, ctx.model, {
        signal: ctx.signal,
        studioMessageId: ctx.studioMessageId,
        history: conversationLines(chat, prompt, {
          budget: ROUTER_TAIL_CHARS,
          maxLines: ROUTER_TAIL_MESSAGES,
        }),
        selection,
      });
      confirmedEdit = intent === 'modify';
    } catch (err) {
      if (ctx.signal.aborted) throw err;
      // A failed check answers instead of editing: a wrong answer costs a retry, a wrong edit changes the diagram.
      intent = 'talk';
      recordDiagnostic('warn', 'Intent check failed', err instanceof Error ? err.message.slice(0, 120) : 'unknown');
    }
  }
  // A short prompt on a diagram that the classifier calls an edit but that names no change, no target and no
  // question: ask what to change, with picks. Opinion prompts never reach this check (the classifier answers them),
  // and prompts that keep a router path or carry a selection skip it. It fails open.
  if (
    intent === 'modify' &&
    !routed &&
    !interview &&
    hasContent(baseGraph) &&
    !decisions?.workspaceOpen &&
    forms === undefined &&
    !questionShaped &&
    !shouldRoute(gate) &&
    (selection?.refs.length ?? 0) === 0 &&
    !selection?.overflow &&
    isShortPrompt(prompt) &&
    !(await isConcreteRequest(prompt, ctx.model, {
      signal: ctx.signal,
      studioMessageId: ctx.studioMessageId,
      history: conversationLines(chat, prompt, { budget: ROUTER_TAIL_CHARS, maxLines: ROUTER_TAIL_MESSAGES }),
    }))
  ) {
    if (ctx.signal.aborted) return { kind: 'cancelled' };
    return askWhat('vague');
  }
  if (intent === 'modify' && kind === 'form' && formRoute) {
    const outcome = await formsOutcome(ctx, { prompt, history, baseGraph, selection, screen, forms, route: formRoute, tasks: tasksOf() });
    if (outcome) return tagRoute(outcome, 'form');
    // No diagram, no User Task or no task to name: nothing to change, so the answer call says so.
    intent = 'talk';
  }
  const answer = async (): Promise<ModelOutcome> => {
    const reply = await explainRichGraph(baseGraph, prompt, ctx.model, {
      signal: ctx.signal,
      studioMessageId: ctx.studioMessageId,
      onText: ctx.onAnswerText,
      history,
      selection,
      context: [screenContext(baseGraph, screen, selection, prompt, forms), await decisionsContext(decisions, prompt)]
        .filter(Boolean)
        .join('\n\n'),
    });
    if (ctx.signal.aborted) return { kind: 'cancelled' };
    const found = parseFindings(reply, baseGraph);
    const { text, suggestions } = parseSuggestions(found.text);
    const { findings } = found;
    return {
      kind: 'answer',
      text,
      ...(findings.length > 0 ? { findings } : suggestions.length > 0 && { suggestions }),
      ...(routed && (kind === 'form' || kind === 'dmn') && { route: kind }),
    };
  };
  if (intent === 'talk') return answer();
  if (kind === 'dmn') {
    return tagRoute(
      await changeDecisionsOutcome(ctx, { prompt, history, decisions, brtId: brtIds.length === 1 ? brtIds[0] : undefined, steps }),
      'dmn',
    );
  }
  // "both" (a process and the decisions behind it): the diagram is edited here with the decisions named as a hint, and
  // the caller writes the decisions once the diagram is stored. Without a named decision it is a plain diagram edit.
  const chain = kind === 'both' ? steps : [];

  const fullEdit = () =>
    editRichGraph(baseGraph as RichGraph, editRequest, ctx.model, {
      signal: ctx.signal,
      studioMessageId: ctx.studioMessageId,
      onProgress: ctx.onProgress,
      history,
      selection,
      decisionSteps: chain,
    });

  let result: RichGraph;
  let frozen: string[] = [];
  let scope: EditScope | undefined;
  if (!baseGraph) {
    // A larger request is outlined first, so the user can correct it before the draft.
    if (
      !interview &&
      outlined === null &&
      chain.length === 0 &&
      !isShortPrompt(prompt) &&
      prompt.trim().split(/\s+/).length <= MAX_OUTLINE_WORDS
    ) {
      const ask = await askOutline(ctx, prompt);
      if (ctx.signal.aborted) return { kind: 'cancelled' };
      if (ask) return ask;
    }
    result = await analyzeRichGraph(editRequest, ctx.model, {
      signal: ctx.signal,
      studioMessageId: ctx.studioMessageId,
      onProgress: ctx.onProgress,
      decisionSteps: chain,
    });
  } else {
    let phase: OpsPhase = 'propose';
    try {
      const plan = await proposeGraphOps(baseGraph, editRequest, ctx.model, {
        signal: ctx.signal,
        studioMessageId: ctx.studioMessageId,
        history,
        selection,
        decisionSteps: chain,
        confirmedEdit,
      });
      if (plan.talk && !confirmedEdit) {
        // The request asks for an opinion, review or explanation and names no change: nothing is applied.
        recordDiagnostic('info', 'Edit route answered', prompt.slice(0, 80));
        return answer();
      }
      if (plan.clarify) {
        if (ctx.signal.aborted) return { kind: 'cancelled' };
        // The answer was not applied: ask the same question again rather than wrap a pick as a new answer.
        if (interview?.kind === 'answer') {
          const { slot, n } = interview;
          return { kind: 'clarify', question: `${t('interview.unplaced')}\n${t(`interview.q.${slot}` as MessageKey)}`, options: [], interview: { slot, n } };
        }
        return { kind: 'clarify', ...plan.clarify };
      }
      if (plan.needsFullGraph || plan.talk) {
        // The intent check said modify and the edit call still answered `talk`: the full edit makes the change (no exit there).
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

  const repaired = await repairIfInvalid(ctx, result, editRequest, !baseGraph);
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
  // An interview builds the diagram answer by answer, so a loose step is expected there.
  if (baseGraph && !interview) result = await mendEdit(ctx, baseGraph, result, prompt);
  // Black boxes next to a process with no pool of its own: store that pool, as the ops path does,
  // so the canvas and the stored graph agree on it.
  result = withProcessPool(result);
  // A new diagram only: an edit keeps the lane the user chose.
  if (!baseGraph) result = decisionsInStepLane(result);
  // A new diagram takes the engine picked before it existed. A Camunda diagram then gets the
  // placeholders its empty required fields need, in the graph the edit is verified against.
  if (!baseGraph) result = adoptPendingTarget(result, useAppStore.getState().pendingTarget);
  result = fillPlaceholders(result).graph;
  // The model never sees the canvas name locks (stripForEdit clears meta), so
  // carry them over from the base graph; applyResult stores result.meta.
  const lockedNames = baseGraph?.meta.lockedNames;
  if (lockedNames) result = { ...result, meta: { ...result.meta, lockedNames } };

  // A cancel can land after the last model call returned; apply nothing then.
  if (ctx.signal.aborted) return { kind: 'cancelled' };
  const after = interview ? await interviewNext(ctx, { ...interview, answer: prompt.trim(), graph: result }) : undefined;
  if (ctx.signal.aborted) return { kind: 'cancelled' };
  return {
    kind: 'graph',
    graph: result,
    ...(after && { interview: after }),
    ...(outlined !== null && { request: outlined.split('\n\n[OUTLINE]\n')[0] }),
    ...(frozen.length > 0 && { frozen: frozen.length }),
    ...(chain.length > 0 && { chain }),
  };
}
