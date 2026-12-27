import { streamText } from 'ai';
import type { ModelMessage, FinishReason, SystemModelMessage } from 'ai';
import { useAppStore } from '@/store/useAppStore';
import { getAdapter } from './providers';
import { buildModelInstance } from './providers/buildModelInstance';
import { newStudioMessageId } from './studio/messageId';
import {
  isJsonModeError,
  jsonModeAvailable,
  jsonOutput,
  rememberJsonModeRejection,
} from './providers/jsonMode';
import type { ImageAttachment, ProviderId, UIMessage } from './providers';
import { MAX_TOKENS, REQUEST_IDLE_TIMEOUT_MS, REQUEST_MAX_MS, RETRYABLE_STATUS } from './llmLimits';
import { errorStatus, isQuotaExhausted, isStudioLimit, chatgptStreamFailure, isChatgptLimit } from './providerErrors';
import { t } from '../i18n';
import { extractJson, parseRichGraph, schemaIssueLines } from './richGraphParse';
import type { RichGraph as RichGraphType } from './richGraphSchema';
import { stripForEdit } from './richGraphStrip';
import { flat } from './promptText';
import { holdEngineLossy } from './engineLossy';
import { mergeOpaque } from './extMerge';
import {
  RICH_GRAPH_ANALYZE_PROMPT,
  RICH_GRAPH_IMAGE_ADDENDUM,
  RICH_GRAPH_EDIT_PROMPT,
  RICH_GRAPH_INTENT_PROMPT,
  RICH_GRAPH_SUBJECT_PROMPT,
  RICH_GRAPH_CONCRETE_PROMPT,
  RICH_GRAPH_INTERVIEW_PROMPT,
  RICH_GRAPH_OUTLINE_PROMPT,
  RICH_GRAPH_ROUTE_PROMPT,
  RICH_GRAPH_EXPLAIN_PROMPT,
  RICH_GRAPH_REPAIR_PROMPT,
  RICH_GRAPH_OPS_PROMPT,
} from './skill';
import { parseGraphEditPlan, type GraphEditPlan } from './richGraphOps';
import { describeUsage, normalizeUsage } from './usage';
import { recordDiagnostic } from './diagnostics';
import { servedBy } from './servedBy';
import { selectionBlock, type ResolvedSelection } from './selectionContext';
import { parseRoute, ROUTE_FALLBACK, type RouteDecision, type RouteResult } from './routing/routeRequest';

export { extractJson, parseRichGraph } from './richGraphParse';

export interface StreamEvent {
  type: 'text_start' | 'text_delta' | 'text_end' | 'finish';
  text?: string;
  finishReason?: FinishReason;
  usage?: unknown;
  /** On 'finish': the provider and model that served the call, for pricing it. */
  provider?: ProviderId;
  model?: string;
}

export interface StreamProgress {
  chars: number;
  elements: number;
}

type TransportOpts = { signal?: AbortSignal; studioMessageId?: string; onProgress?: (progress: StreamProgress) => void };

const MAX_ATTEMPTS = 2;
const RETRY_DELAY_MS = 1000;

export async function* streamLLMResponse(
  messages: UIMessage[],
  systemPrompt: string,
  customModel?: string,
  opts?: { signal?: AbortSignal; studioMessageId?: string; json?: boolean },
): AsyncGenerator<StreamEvent, void, unknown> {
  const state = useAppStore.getState();
  const { provider, apiKey } = state;

  // Studio has no user key: its credential is the cloud sign-in token, added by the Studio fetch.
  if (!apiKey && provider !== 'studio' && provider !== 'chatgpt') {
    throw new Error(t('errors.keyRequired'));
  }

  const controller = new AbortController();
  let timeoutMessage: string | null = null;
  const expire = (message: string) => {
    timeoutMessage ??= message;
    controller.abort();
  };
  const maxTimer = setTimeout(() => expire(t('errors.maxTime')), REQUEST_MAX_MS);
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  const armIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => expire(t('errors.idle')), REQUEST_IDLE_TIMEOUT_MS);
  };
  // Not armed until the provider sends its first part: a reasoning model may think for
  // minutes before it answers, and only REQUEST_MAX_MS bounds that wait.
  const onAbort = () => controller.abort();
  opts?.signal?.addEventListener('abort', onAbort);
  if (opts?.signal?.aborted) controller.abort();

  try {
    const adapter = getAdapter(provider as ProviderId);
    const modelToUse = customModel || adapter.defaultModel;
    // Anthropic caches only behind an explicit breakpoint; the system prompt is the large static prefix.
    // OpenAI, Gemini and DeepSeek cache a stable prefix on their own.
    const system: string | SystemModelMessage =
      provider === 'anthropic'
        ? { role: 'system', content: systemPrompt, providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } } }
        : systemPrompt;
    const formattedMessages: ModelMessage[] = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role, content: m.content }) as ModelMessage);

    const modelInstance = await buildModelInstance(
      provider as ProviderId,
      apiKey,
      modelToUse,
      state.routerBaseUrl,
      opts?.studioMessageId ?? newStudioMessageId(),
    );

    let yieldedText = false;
    // Native JSON mode for calls that return JSON; dropped, and remembered for the session, if the provider rejects it.
    let jsonMode = Boolean(opts?.json) && jsonModeAvailable(provider as ProviderId, adapter.jsonMode, modelToUse);

    for (let attempt = 1; ; attempt++) {
      // streamText swallows provider errors and ends the stream; the real one arrives here.
      let streamError: unknown;
      let planError: Error | null = null;
      clearTimeout(idleTimer);
      try {
        const result = await streamText({
          model: modelInstance,
          system,
          messages: formattedMessages,
          // Reasoning models spend part of this budget on hidden thinking tokens.
          maxOutputTokens: adapter.maxOutputTokens ?? MAX_TOKENS,
          abortSignal: controller.signal,
          // The SDK would back off and retry a Studio 429 (a daily limit) for seconds before the alert shows; the loop below decides retries.
          maxRetries: provider === 'studio' || provider === 'chatgpt' ? 0 : undefined,
          output: jsonMode ? jsonOutput : undefined,
          // OpenAI-compatible providers (DeepSeek in thinking mode) stream reasoning_content that the SDK
          // drops; raw chunks still reach fullStream and keep the idle timer alive.
          includeRawChunks: true,
          onError: ({ error }) => {
            streamError = error;
          },
        });

        // fullStream carries reasoning and raw parts too, so thinking counts as activity.
        // 'start' is emitted before the provider answers, so it does not count.
        for await (const part of result.fullStream) {
          if (part.type !== 'start') armIdle();
          if (part.type === 'raw' && provider === 'chatgpt') planError ??= chatgptStreamFailure(part.rawValue);
          if (part.type !== 'text-delta') continue;
          yieldedText = true;
          yield { type: 'text_delta', text: part.text };
        }

        if (controller.signal.aborted) {
          throw timeoutMessage ? new Error(timeoutMessage) : new Error('Request aborted.');
        }
        if (planError || streamError) throw planError ?? streamError;

        const usage = await result.usage;
        if (import.meta.env.DEV) console.debug('[llm] usage', usage);

        const finishReason = await result.finishReason;
        yield { type: 'finish', finishReason, usage, provider: provider as ProviderId, model: modelToUse };
        return;
      } catch (caught) {
        const error = planError ?? streamError ?? caught;
        const message = error instanceof Error ? error.message : String(error);
        if (timeoutMessage) throw new Error(timeoutMessage, { cause: caught });
        if (controller.signal.aborted) throw new Error(message, { cause: caught });
        if (jsonMode && !yieldedText && isJsonModeError(error)) {
          jsonMode = false;
          rememberJsonModeRejection(provider as ProviderId, modelToUse);
          recordDiagnostic('info', 'JSON mode unsupported', provider);
          attempt--; // the fallback is not a transient-error retry
          continue;
        }
        const status = errorStatus(error);
        if (
          yieldedText ||
          attempt >= MAX_ATTEMPTS ||
          status === undefined ||
          !RETRYABLE_STATUS.has(status) ||
          isQuotaExhausted(error) ||
          isStudioLimit(error) ||
          isChatgptLimit(error)
        ) {
          throw error instanceof Error ? error : new Error(message, { cause: caught });
        }
        await new Promise<void>((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      }
    }
  } finally {
    clearTimeout(maxTimer);
    clearTimeout(idleTimer);
    opts?.signal?.removeEventListener('abort', onAbort);
  }
}

const ELEMENT_TYPE_RE = /"type"\s*:\s*"bpmn:/g;

export async function collectStream(
  messages: UIMessage[],
  systemPrompt: string,
  customModel?: string,
  // `onText` gets the whole reply so far; the form draft and the chat answer read it. Other BPMN callers pass none.
  opts?: TransportOpts & { json?: boolean; onText?: (text: string) => void },
): Promise<{ text: string; finishReason?: FinishReason }> {
  let text = '';
  // Each attempt writes a new graph, so the consumer restarts its count.
  opts?.onProgress?.({ chars: 0, elements: 0 });
  let finishReason: FinishReason | undefined;
  for await (const event of streamLLMResponse(messages, systemPrompt, customModel, opts)) {
    if (event.type === 'text_delta' && event.text) {
      text += event.text;
      opts?.onProgress?.({ chars: text.length, elements: text.match(ELEMENT_TYPE_RE)?.length ?? 0 });
      opts?.onText?.(text);
    }
    if (event.type === 'finish') {
      finishReason = event.finishReason;
      const usage = normalizeUsage(event.usage);
      // A failed or truncated attempt still spent tokens, so every finish counts.
      if (usage) {
        const { provider, model } = event;
        useAppStore.getState().recordUsage(usage, provider && model ? { provider, model } : undefined);
        recordDiagnostic('info', 'Usage', `${provider} ${model}: ${describeUsage(usage)}`);
      }
    }
  }
  return { text, finishReason };
}

const RICH_RETRY_HINT =
  'Your last response failed schema validation. Output ONLY the raw JSON object matching the RichGraph schema — no fences, no prose.';

// Names what failed so the retry fixes it instead of rewriting blindly.
const schemaRetryHint = (error: unknown): string => {
  const lines = schemaIssueLines(error);
  return lines.length
    ? `${RICH_RETRY_HINT} These fields are wrong; fix them and keep everything else as is:\n${lines.join('\n')}`
    : RICH_RETRY_HINT;
};

// Ids of the graph being edited: the model echoes them, so they stay valid even when old.
const knownIds = (graph?: RichGraphType): ReadonlySet<string> | undefined =>
  graph
    ? new Set(
        [
          ...graph.elements,
          ...graph.flows,
          ...(graph.lanes ?? []),
          ...(graph.pools ?? []),
          ...(graph.messages ?? []),
          ...(graph.signals ?? []),
          ...(graph.errors ?? []),
          ...(graph.escalations ?? []),
        ].map((item) => item.id),
      )
    : undefined;

const parseGraph = (text: string, base?: RichGraphType): RichGraphType =>
  parseRichGraph(
    text,
    (repairs) => recordDiagnostic('info', 'Output repaired', repairs.slice(0, 5).join('; ')),
    { known: knownIds(base) },
  );

// An empty assistant turn is rejected or mangled by some providers (Anthropic sends an empty text block,
// Gemini a model turn with no parts), so the retry carries it only when there is text to show.
export const retryTurns = (text: string, hint: string): UIMessage[] => [
  ...(text.trim() ? [{ role: 'assistant' as const, content: text }] : []),
  { role: 'user', content: hint },
];

const TRUNCATION_HINT =
  'Your previous output was cut off by the output limit. Return the complete RichGraph JSON, compact: omit element descriptions and attributes.custom.';

/** Earlier user requests, oldest first, so the model can resolve "undo that". */
export function historyBlock(graph: RichGraphType, limit = 5): string {
  const prompts = graph.meta.editHistory
    .slice(-limit)
    .map((entry) => `- ${flat(entry.prompt)}`);
  return prompts.length ? `\n\n[HISTORY]\n${prompts.join('\n')}` : '';
}

/** `history`: conversation lines from the chat; none means the edit-history prompts. */
type WithHistory = { history?: string[]; selection?: ResolvedSelection; decisionSteps?: RouteDecision[] };
const historyFor = (graph: RichGraphType | null, lines?: string[]) =>
  lines?.length ? `\n\n[HISTORY]\n${lines.join('\n')}` : graph ? historyBlock(graph) : '';

// The selected canvas items, between the history and the request; nothing when none is selected.
const selectionFor = (graph: RichGraphType | null, selection?: ResolvedSelection) =>
  graph ? selectionBlock(graph, selection) : '';

// The decisions that are written as tables right after this change, so the diagram gets one Business Rule Task for each.
// Names are the user's or the router's text: one line, no quotes, never a section tag.
const STEP_NAME_CHARS = 120;
const STEP_ID_CHARS = 80;
const decisionStepsFor = (steps?: RouteDecision[]): string => {
  const lines = (steps ?? []).flatMap((step) => {
    const name = flat(step.name).replace(/"/g, "'").slice(0, STEP_NAME_CHARS);
    const id = step.brtId ? flat(step.brtId).slice(0, STEP_ID_CHARS) : '';
    return name ? [`- "${name}"${id ? ` (task id: ${id})` : ''}`] : [];
  });
  return lines.length > 0 ? `\n\n[DECISION STEPS]\n${lines.join('\n')}` : '';
};

// What [STATE] holds: the diagram without engine data, or a note that the canvas is empty.
const stateFor = (graph: RichGraphType | null): string =>
  graph ? JSON.stringify(stripForEdit(graph)) : '(no diagram yet)';

async function generateRichGraph(
  messages: UIMessage[],
  systemPrompt: string,
  customModel?: string,
  callOpts?: TransportOpts,
  base?: RichGraphType,
): Promise<RichGraphType> {
  // One id for the call and its truncation and schema retries: they are the same message.
  const opts = { ...callOpts, studioMessageId: callOpts?.studioMessageId ?? newStudioMessageId() };
  // Native JSON mode for the graph and its truncation retry. The schema retry runs in plain text:
  // if JSON mode returned empty or unparseable content, asking for it again would repeat the failure.
  const jsonOpts = { ...opts, json: true };
  const first = await collectStream(messages, systemPrompt, customModel, jsonOpts);
  let text = first.text;

  if (first.finishReason === 'length') {
    recordDiagnostic(
      'warn',
      'Truncation retry',
      `${servedBy(customModel)}: first response hit the output limit; retrying compact.`,
    );
    const compact = await collectStream(
      [...messages, ...retryTurns(text, TRUNCATION_HINT)],
      systemPrompt,
      customModel,
      jsonOpts,
    );
    if (compact.finishReason === 'length') {
      throw new Error(t('errors.tooLarge'));
    }
    text = compact.text;
  }

  try {
    return parseGraph(text, base);
  } catch (error) {
    if (opts?.signal?.aborted) throw error;
    recordDiagnostic(
      'warn',
      'Schema retry',
      `${servedBy(customModel)}: ${(error instanceof Error ? error.message : String(error)).slice(0, 200)}`,
    );
    const retry = await collectStream(
      [...messages, ...retryTurns(text, schemaRetryHint(error))],
      systemPrompt,
      customModel,
      opts,
    );
    return parseGraph(retry.text, base);
  }
}

export async function analyzeRichGraph(
  prompt: string,
  customModel?: string,
  opts?: TransportOpts & Pick<WithHistory, 'decisionSteps'>,
): Promise<RichGraphType> {
  return generateRichGraph(
    [{ role: 'user', content: `${prompt}${decisionStepsFor(opts?.decisionSteps)}` }],
    RICH_GRAPH_ANALYZE_PROMPT,
    customModel,
    opts,
  );
}
export async function analyzeRichGraphFromImage(
  image: ImageAttachment,
  prompt: string,
  customModel?: string,
  opts?: TransportOpts,
): Promise<RichGraphType> {
  const text = prompt.trim() || 'Model the business process shown in this image.';
  return generateRichGraph(
    [
      {
        role: 'user',
        content: [
          { type: 'image', image: image.dataUrl, mediaType: image.mediaType },
          { type: 'text', text },
        ],
      },
    ],
    RICH_GRAPH_ANALYZE_PROMPT + RICH_GRAPH_IMAGE_ADDENDUM,
    customModel,
    opts,
  );
}

// The model never sees engine data, so its full-graph reply has none: it comes back from the graph it edited.
function withOpaque(base: RichGraphType, result: RichGraphType): RichGraphType {
  const { graph, lossy } = mergeOpaque(base, result);
  if (lossy.length > 0) recordDiagnostic('warn', 'Engine data dropped', lossy.slice(0, 5).join('; '));
  holdEngineLossy(lossy);
  return graph;
}

export async function editRichGraph(
  current: RichGraphType,
  prompt: string,
  customModel?: string,
  opts?: TransportOpts & WithHistory,
): Promise<RichGraphType> {
  const content = `[STATE]\n${JSON.stringify(stripForEdit(current))}${historyFor(current, opts?.history)}${selectionFor(current, opts?.selection)}${decisionStepsFor(opts?.decisionSteps)}\n\n[REQ]\n${prompt}`;
  return withOpaque(
    current,
    await generateRichGraph([{ role: 'user', content }], RICH_GRAPH_EDIT_PROMPT, customModel, opts, current),
  );
}


export async function determineIntent(
  prompt: string,
  graph: RichGraphType | null,
  customModel?: string,
  opts?: { signal?: AbortSignal; studioMessageId?: string } & WithHistory,
): Promise<'modify' | 'talk'> {
  // Only the short tail, with no edit-history fallback: the router needs the last turn, not the past.
  const tail = opts?.history?.length ? `\n\n[HISTORY]\n${opts.history.join('\n')}` : '';
  const content = `[STATE]\n${stateFor(graph)}${tail}${selectionFor(graph, opts?.selection)}\n\n[REQUEST]\n${prompt}`;
  const { text } = await collectStream(
    [{ role: 'user', content }],
    RICH_GRAPH_INTENT_PROMPT,
    customModel,
    { ...opts, json: true },
  );
  try {
    const parsed = JSON.parse(extractJson(text)) as { intent?: unknown };
    return parsed.intent === 'modify' ? 'modify' : 'talk';
  } catch {
    return 'talk';
  }
}

/** Whether a short first request says what the diagram is about. Any failure or unreadable reply is `true`: a failed check never blocks a diagram. */
export async function hasProcessSubject(
  prompt: string,
  customModel?: string,
  opts?: { signal?: AbortSignal; studioMessageId?: string },
): Promise<boolean> {
  try {
    const { text } = await collectStream(
      [{ role: 'user', content: `[REQUEST]\n${prompt}` }],
      RICH_GRAPH_SUBJECT_PROMPT,
      customModel,
      { ...opts, json: true },
    );
    const parsed = JSON.parse(extractJson(text)) as { hasSubject?: unknown };
    return parsed.hasSubject !== false;
  } catch {
    return true;
  }
}

/**
 * The wording of one interview question: `{question, picks}` with 2 or 3 picks (no picks when the model gave fewer).
 * Any failure or unreadable reply is null: the caller asks its fixed question instead.
 */
export async function interviewQuestion(
  slot: string,
  digest: string,
  lastAnswer: string,
  customModel?: string,
  opts?: { signal?: AbortSignal; studioMessageId?: string },
): Promise<{ question: string; picks: string[] } | null> {
  try {
    const { text } = await collectStream(
      [{ role: 'user', content: `[SLOT]\n${slot}\n\n[DIAGRAM]\n${digest || '(empty)'}\n\n[LAST ANSWER]\n${lastAnswer}` }],
      RICH_GRAPH_INTERVIEW_PROMPT,
      customModel,
      { ...opts, json: true },
    );
    const parsed = JSON.parse(extractJson(text)) as { question?: unknown; picks?: unknown };
    const question = typeof parsed.question === 'string' ? parsed.question.trim() : '';
    if (!question || question.length > 300) return null;
    const picks = (Array.isArray(parsed.picks) ? parsed.picks : [])
      .filter((pick): pick is string => typeof pick === 'string' && pick.trim() !== '' && pick.length <= 80)
      .map((pick) => pick.trim());
    return { question, picks: picks.length >= 2 ? picks.slice(0, 3) : [] };
  } catch {
    return null;
  }
}

export type Outline = { phases: string[]; decisions: { question: string; onNo: string }[] };

/**
 * The phases and decisions of a new diagram, shown to the user before it is drawn. Any failure, unreadable reply or
 * fewer than 4 phases is null: the caller draws at once.
 */
export async function outlineNewDiagram(
  prompt: string,
  customModel?: string,
  opts?: { signal?: AbortSignal; studioMessageId?: string },
): Promise<Outline | null> {
  try {
    const { text } = await collectStream(
      [{ role: 'user', content: prompt }],
      RICH_GRAPH_OUTLINE_PROMPT,
      customModel,
      { ...opts, json: true },
    );
    const parsed = JSON.parse(extractJson(text)) as { phases?: unknown; decisions?: unknown };
    // One line each: the outline is sent back to the model as a numbered list.
    const line = (value: unknown, max: number): string => {
      const out = typeof value === 'string' ? flat(value) : '';
      return out.length <= max ? out : '';
    };
    const phases = (Array.isArray(parsed.phases) ? parsed.phases : []).map((phase) => line(phase, 120)).filter(Boolean);
    if (phases.length < 4) return null;
    const decisions = (Array.isArray(parsed.decisions) ? parsed.decisions : []).flatMap((item) => {
      const { question, onNo } = (item ?? {}) as { question?: unknown; onNo?: unknown };
      const decision = { question: line(question, 200), onNo: line(onNo, 200) };
      return decision.question && decision.onNo ? [decision] : [];
    });
    return { phases: phases.slice(0, 10), decisions: decisions.slice(0, 5) };
  } catch {
    return null;
  }
}

/** Whether a short request on an existing diagram says what to change. Any failure or unreadable reply is `true`: a failed check never blocks an edit. */
export async function isConcreteRequest(
  prompt: string,
  customModel?: string,
  opts?: { signal?: AbortSignal; studioMessageId?: string } & Pick<WithHistory, 'history'>,
): Promise<boolean> {
  try {
    const tail = opts?.history?.length ? `[HISTORY]\n${opts.history.join('\n')}\n\n` : '';
    const { text } = await collectStream(
      [{ role: 'user', content: `${tail}[REQUEST]\n${prompt}` }],
      RICH_GRAPH_CONCRETE_PROMPT,
      customModel,
      { ...opts, json: true },
    );
    const parsed = JSON.parse(extractJson(text)) as { concrete?: unknown };
    return parsed.concrete !== false;
  } catch {
    return true;
  }
}

/** What the router is told besides the request: the decisions workspace and the decisions the diagram has. */
export interface RouteContext {
  workspaceOpen: boolean;
  /** Names of the decisions, as the user sees them. */
  decisionNames: string[];
  /** What is selected in the Decisions workspace, as chip labels. */
  selected?: string[];
  /** The form workspace: whether it is open, and the User Task whose form is shown. */
  formWorkspace?: { open: boolean; task?: string };
  /** Every User Task with the state of its form, as the user sees it. */
  userTasks?: { name: string; form: 'form' | 'no form' | 'form, kept as it is' }[];
  /** The last assistant reply was about forms or about decisions. */
  previous?: 'form' | 'dmn';
}

const MAX_ROUTE_DECISIONS = 20;
const MAX_ROUTE_USER_TASKS = 30;
const MAX_ROUTE_SELECTED = 5;

const quoted = (names: string[]) => names.map((name) => `"${flat(name).replace(/"/g, "'").slice(0, 60)}"`).join('; ');

function routeContext(graph: RichGraphType | null, context: RouteContext): string {
  const names = context.decisionNames.filter((name) => flat(name));
  const lines = [
    `Decisions workspace: ${context.workspaceOpen ? 'open' : 'closed'}`,
    ...(context.formWorkspace
      ? [`Form workspace: ${context.formWorkspace.open ? `open${context.formWorkspace.task && flat(context.formWorkspace.task) ? `, form of ${quoted([context.formWorkspace.task])}` : ''}` : 'closed'}`]
      : []),
    `Diagram: ${graph ? `${graph.elements.length} steps` : 'none yet'}`,
    `Decisions: ${names.length > 0 ? `${quoted(names.slice(0, MAX_ROUTE_DECISIONS))}${names.length > MAX_ROUTE_DECISIONS ? `; +${names.length - MAX_ROUTE_DECISIONS} more` : ''}` : 'none'}`,
  ];
  if (context.userTasks) {
    const tasks = context.userTasks.filter((task) => flat(task.name));
    lines.push(
      `User Tasks: ${
        tasks.length > 0
          ? `${tasks
              .slice(0, MAX_ROUTE_USER_TASKS)
              .map((task) => `${quoted([task.name])} (${task.form})`)
              .join('; ')}${tasks.length > MAX_ROUTE_USER_TASKS ? `; +${tasks.length - MAX_ROUTE_USER_TASKS} more` : ''}`
          : 'none'
      }`,
    );
  }
  if (context.previous) lines.push(`Previous turn: ${context.previous === 'form' ? 'forms' : 'decisions'}`);
  const selected = (context.selected ?? []).filter((label) => flat(label)).slice(0, MAX_ROUTE_SELECTED);
  if (selected.length > 0) lines.push(`Selected in the workspace: ${quoted(selected)}`);
  return `\n\n[CONTEXT]\n${lines.join('\n')}`;
}

/**
 * One router call: is the request a question or a change, and is it about the diagram, the decisions or both.
 * A reply that cannot be read is `ROUTE_FALLBACK`; a failed call throws, and the caller falls back too.
 */
export async function routeModelRequest(
  prompt: string,
  graph: RichGraphType | null,
  context: RouteContext,
  customModel?: string,
  opts?: { signal?: AbortSignal; studioMessageId?: string } & WithHistory,
): Promise<RouteResult> {
  const tail = opts?.history?.length ? `\n\n[HISTORY]\n${opts.history.join('\n')}` : '';
  const content = `${routeContext(graph, context).trimStart()}${tail}${selectionFor(graph, opts?.selection)}\n\n[REQUEST]\n${prompt}`;
  const { text } = await collectStream([{ role: 'user', content }], RICH_GRAPH_ROUTE_PROMPT, customModel, {
    ...opts,
    json: true,
  });
  try {
    return parseRoute(JSON.parse(extractJson(text)));
  } catch {
    return ROUTE_FALLBACK;
  }
}

export async function explainRichGraph(
  graph: RichGraphType | null,
  question: string,
  customModel?: string,
  // `context` holds the pre-built [SCREEN] and [FORMS] blocks; only the answer call reads them.
  opts?: { signal?: AbortSignal; studioMessageId?: string; context?: string; onText?: (text: string) => void } & WithHistory,
): Promise<string> {
  const context = opts?.context ? `\n\n${opts.context}` : '';
  const content = `[STATE]\n${stateFor(graph)}${historyFor(graph, opts?.history)}${selectionFor(graph, opts?.selection)}${context}\n\n[QUESTION]\n${question}`;
  const { text } = await collectStream(
    [{ role: 'user', content }],
    RICH_GRAPH_EXPLAIN_PROMPT,
    customModel,
    opts,
  );
  return text.trim();
}

export const CONFIRMED_EDIT_NOTE =
  'This request was already judged to be a change to the diagram. Do not answer {"talk": true}: make the best edit you can, or ask one clarifying question.';

export async function proposeGraphOps(
  current: RichGraphType,
  prompt: string,
  customModel?: string,
  // `confirmedEdit`: the intent check already judged this request a change, so the `{"talk": true}` exit is closed.
  opts?: TransportOpts & WithHistory & { confirmedEdit?: boolean },
): Promise<GraphEditPlan> {
  const confirmed = opts?.confirmedEdit ? `\n\n[NOTE]\n${CONFIRMED_EDIT_NOTE}` : '';
  const content = `[STATE]\n${JSON.stringify(stripForEdit(current))}${historyFor(current, opts?.history)}${selectionFor(current, opts?.selection)}${decisionStepsFor(opts?.decisionSteps)}\n\n[REQ]\n${prompt}${confirmed}`;
  const { text } = await collectStream(
    [{ role: 'user', content }],
    RICH_GRAPH_OPS_PROMPT,
    customModel,
    { ...opts, json: true },
  );
  return parseGraphEditPlan(text);
}

export async function repairRichGraph(
  graph: RichGraphType,
  errors: string[],
  prompt: string,
  customModel?: string,
  opts?: TransportOpts,
): Promise<RichGraphType> {
  const content = [
    '[STATE]',
    JSON.stringify(stripForEdit(graph)),
    '',
    '[ERRORS]',
    ...errors.map((error) => `- ${error}`),
    '',
    '[REQ]',
    `Fix these semantic errors without changing the user's request: ${prompt}`,
  ].join('\n');
  return withOpaque(
    graph,
    await generateRichGraph([{ role: 'user', content }], RICH_GRAPH_REPAIR_PROMPT, customModel, opts, graph),
  );
}
