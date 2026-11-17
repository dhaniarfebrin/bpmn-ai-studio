import { collectStream, retryTurns } from '../llmTransport';
import { recordDiagnostic } from '../diagnostics';
import { MAX_TOKENS } from '../llmLimits';
import { getAdapter } from '../providers';
import { servedBy } from '../servedBy';
import { newStudioMessageId } from '../studio/messageId';
import type { ProviderId, UIMessage } from '../providers';
import type { RichGraph } from '../richGraphSchema';
import { checkForms, fixAiForms, type KnownField } from './formConsistency';
import { buildFormContext, oneLine, type FormContext } from './formContext';
import { parseReplyJson } from './formRepair';
import { parseDraft, type DraftTask } from './formDraft';
import { mergeForm, type MergeResult } from './formMerge';
import { normalizeAiResult, type FormDiagnostic } from './formNormalize';
import { FORMS_SYSTEM_PROMPT } from './formSkill';
import {
  FORM_LIMITS,
  variableTypeOf,
  type AiTaskForm,
  type AiVariable,
  type Field,
  type FormSpec,
} from './formSpec';
import type { FormIssue } from './formValidate';

/**
 * AI form generation: `generateForms` writes the forms of many User Tasks in one JSON-mode
 * call (or a few batches), `regenerateForm` rewrites one. Neither touches storage: the result is
 * a proposal (merged specs, summary, issues) the UI shows for review. JSON mode stays the primary
 * path; no tool calling.
 */

/** Output budget per task, from the spike (150 to 210 completion tokens) with headroom for the full schema. */
const TOKENS_PER_TASK = 250;
/** Share of the output limit one batch may plan to use. */
const OUTPUT_SHARE = 0.5;
const MAX_BATCH = 30;
/** Fields of one stored form listed in `[FORMS already made]`. */
const LISTED_FORMS = 40;
const DRAFT_STEP_CHARS = 60;

/** Tasks per call so the reply fits the provider's output limit: 8192 gives 16, 16384 gives 32 (capped). */
export function batchSizeFor(maxOutputTokens: number): number {
  return Math.max(
    1,
    Math.min(MAX_BATCH, Math.floor((maxOutputTokens * OUTPUT_SHARE) / TOKENS_PER_TASK))
  );
}

/** Split `ids` (already in flow order) into even batches of at most `size`. */
export function chunkTasks<T>(ids: readonly T[], size: number): T[][] {
  if (ids.length === 0) return [];
  const count = Math.ceil(ids.length / size);
  const per = Math.ceil(ids.length / count);
  const out: T[][] = [];
  for (let i = 0; i < ids.length; i += per) out.push(ids.slice(i, i + per));
  return out;
}

export class FormGenerationError extends Error {
  code: 'noForms';
  constructor(code: 'noForms', message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'FormGenerationError';
    this.code = code;
  }
}

export interface FormProgress {
  /** `context`: the outline is built. `dictionary`: the model writes the variable list. `forms`: it writes forms. */
  phase: 'context' | 'dictionary' | 'forms' | 'validating' | 'done';
  /** 1-based batch being written, and how many there are now (a truncated batch splits). */
  batch: number;
  batches: number;
  tasksTotal: number;
  /** Tasks finished: earlier batches plus closed tasks of the one streaming. */
  tasksDone: number;
  fieldsDone: number;
  /** Ghost cards for the tasks of the streaming batch, from a tolerant parse. */
  draft: DraftTask[];
}

export interface FormGenOptions {
  signal?: AbortSignal;
  studioMessageId?: string;
  /** The provider that serves the calls; the caller reads it from the store. */
  provider: ProviderId;
  /** Model id; the provider's default when absent. */
  model?: string;
  /** Language of labels, named in the outline (`en`, `id`). */
  lang?: string;
  onProgress?: (progress: FormProgress) => void;
  /** The user's request for these forms (`[REQ]`). */
  request?: string;
  /** Stored forms by task id: context for the model, the `[KEEP]` list and the merge base. */
  forms?: Readonly<Record<string, FormSpec>>;
  /** Merge into forms the user locked too. */
  force?: boolean;
  now?: number;
  newId?: () => string;
}

export interface GenerateFormsOptions extends FormGenOptions {
  /** Write only these User Tasks. Default: all of them. */
  taskIds?: readonly string[];
}

export type FailReason = 'missing' | 'truncated' | 'invalid' | 'error';

export interface FormsProposal {
  /** The shared dictionary after the fixes. */
  variables: AiVariable[];
  /** One entry per task that got a form, in flow order. */
  results: { taskId: string; merge: MergeResult }[];
  failed: { taskId: string; reason: FailReason; message?: string }[];
  /** Tasks left alone because the user locked the form. */
  skipped: { taskId: string; reason: 'locked' }[];
  /** `validateForms` over the merged forms plus the stored forms of the other tasks. */
  issues: FormIssue[];
  diagnostics: FormDiagnostic[];
  context: FormContext;
}

const ABORT_MESSAGE = 'Request aborted.';

const kindsOf = (fields: readonly Field[] | readonly KnownField[]): KnownField[] =>
  fields.map((f) => ({ key: f.key, kind: f.kind }));

function keepBlock(forms: Readonly<Record<string, FormSpec>>, taskIds: readonly string[]): string {
  const lines: string[] = [];
  for (const id of taskIds) {
    for (const f of forms[id]?.fields ?? []) {
      if (f.origin !== 'user' && !f.edited) continue;
      const opts = f.options?.length
        ? ` options=${f.options.map((o) => oneLine(o.value, FORM_LIMITS.optionValue)).join('|')}`
        : '';
      lines.push(`- ${id}: ${f.key} ${f.kind} "${oneLine(f.label, FORM_LIMITS.label)}"${opts}`);
    }
  }
  return lines.length ? `[KEEP]\n${lines.join('\n')}` : '';
}

function formsBlock(known: ReadonlyMap<string, readonly KnownField[]>): string {
  const lines: string[] = [];
  for (const [id, fields] of known) {
    if (lines.length >= LISTED_FORMS) break;
    const inputs = fields.filter((f) => f.kind !== 'display' && variableTypeOf(f.kind) !== null);
    if (inputs.length) lines.push(`${id}: ${inputs.map((f) => `${f.key}:${f.kind}`).join(', ')}`);
  }
  return lines.length ? `[FORMS already made]\n${lines.join('\n')}` : '';
}

function variablesBlock(variables: readonly AiVariable[]): string {
  return variables.length
    ? `[VARIABLES known] ${variables.map((v) => `${v.key}:${v.type}`).join(', ')}`
    : '';
}

/** Names the model wrote as keys that are not valid identifiers (the normalizer had to repair or drop them). */
function invalidKeyNames(diags: readonly FormDiagnostic[]): string[] {
  const names: string[] = [];
  for (const d of diags) {
    if (d.message === 'Form field key normalized') names.push((d.detail ?? '').split(' -> ')[0]);
    else if (d.message === 'Form field key made by code')
      names.push('(a field without a valid key)');
    else if (d.message === 'Form variable dropped' && d.detail?.includes('bad key'))
      names.push(d.detail.split(':')[0]);
  }
  return [...new Set(names.map((n) => clean(n).slice(0, 40)))].slice(0, 8);
}

/** Model text going back into a prompt: one line, no block tags. */
const clean = (text: string): string => oneLine(text, 300);

const RETRY_HINT =
  'Your last response was not usable. Output ONLY the raw JSON object {"forms":[...]} - no fences, no prose.';

function summarize(diags: readonly FormDiagnostic[], max = 5): string {
  return diags
    .slice(0, max)
    .map((d) => (d.detail ? `${d.message}: ${d.detail}` : d.message))
    .join('; ');
}

interface Batch {
  ids: string[];
}

export async function generateForms(
  graph: RichGraph,
  opts: GenerateFormsOptions
): Promise<FormsProposal> {
  const ctx = buildFormContext(graph, { lang: opts.lang });
  const stored = opts.forms ?? {};
  const wanted = opts.taskIds ? new Set(opts.taskIds) : undefined;
  const target = ctx.taskIds.filter((id) => !wanted || wanted.has(id));

  const skipped: FormsProposal['skipped'] = [];
  const writing: string[] = [];
  for (const id of target) {
    if (stored[id]?.meta.locked && !opts.force) skipped.push({ taskId: id, reason: 'locked' });
    else writing.push(id);
  }

  const adapter = getAdapter(opts.provider);
  const modelName = opts.model || adapter.defaultModel;
  const batchSize = batchSizeFor(adapter.maxOutputTokens ?? MAX_TOKENS);

  // Forms that exist and are not being written now are ground truth for keys and types.
  const writingSet = new Set(writing);
  const known = new Map<string, readonly KnownField[]>();
  for (const id of ctx.taskIds)
    if (!writingSet.has(id) && stored[id]) known.set(id, kindsOf(stored[id].fields));

  let dictionary: AiVariable[] = [];
  const aiForms = new Map<string, AiTaskForm>();
  const failed: FormsProposal['failed'] = [];
  const diagnostics: FormDiagnostic[] = [];
  let firstError: unknown;

  const queue: Batch[] = chunkTasks(writing, batchSize).map((ids) => ({ ids }));
  let batchNo = 0;
  let totalBatches = queue.length;
  let doneTasks = 0;
  let doneFields = 0;
  const emit = (phase: FormProgress['phase'], draft: DraftTask[] = []) => {
    const closed = draft.filter((d) => d.done);
    opts.onProgress?.({
      phase,
      batch: batchNo,
      batches: totalBatches,
      tasksTotal: writing.length,
      tasksDone: doneTasks + closed.length,
      fieldsDone: doneFields + draft.reduce((n, d) => n + d.fields.length, 0),
      draft,
    });
  };
  emit('context');

  while (queue.length) {
    if (opts.signal?.aborted) throw new Error(ABORT_MESSAGE);
    const { ids } = queue.shift()!;
    batchNo++;
    const idSet = new Set(ids);

    const blocks = [
      ctx.outline,
      formsBlock(known),
      variablesBlock(dictionary),
      keepBlock(stored, ids),
      ids.length < ctx.taskIds.length ? `[WRITE] ${ids.join(', ')}` : '',
      opts.request?.trim() ? `[REQ] ${opts.request.trim()}` : '',
    ].filter(Boolean);
    const messages: UIMessage[] = [{ role: 'user', content: blocks.join('\n\n') }];

    let lastLen = -DRAFT_STEP_CHARS;
    const onText = (text: string) => {
      if (text.length < lastLen) lastLen = -DRAFT_STEP_CHARS; // a retry starts the reply over
      if (text.length - lastLen < DRAFT_STEP_CHARS && text.length > 0) return;
      lastLen = text.length;
      const draft = parseDraft(text);
      emit(draft.stage === 'forms' ? 'forms' : 'dictionary', draft.tasks);
    };

    try {
      // One id for the call and its schema retry when the caller gave none.
      const studioMessageId = opts.studioMessageId ?? newStudioMessageId();
      const first = await collectStream(messages, FORMS_SYSTEM_PROMPT, opts.model, {
        signal: opts.signal,
        studioMessageId,
        json: true,
        onText,
      });
      let truncated = first.finishReason === 'length';
      let outcome = truncated ? undefined : readReply(first.text, idSet);

      // One corrective retry when the reply is unusable or a key the model wrote is not a valid
      // identifier. The normalizer repairs such keys, but a model that breaks the key rule is asked again.
      const unusable = !outcome || outcome.forms.length === 0;
      const badKeys = outcome ? invalidKeyNames(outcome.diagnostics) : [];
      if (!truncated && (unusable || badKeys.length > 0)) {
        if (opts.signal?.aborted) throw new Error(ABORT_MESSAGE);
        const why = clean(
          badKeys.length
            ? `these keys are not camelCase English identifiers (^[a-z][A-Za-z0-9]*$): ${badKeys.join(', ')}. Write the whole JSON again with valid keys`
            : outcome
              ? summarize(outcome.diagnostics) || 'no valid form'
              : 'the reply was not valid JSON'
        );
        recordDiagnostic('warn', 'Form schema retry', `${servedBy(opts.model)}: ${why.slice(0, 200)}`);
        const fallback = unusable ? undefined : outcome;
        // Plain text, like the graph's schema retry: JSON mode just returned something unusable.
        const second = await collectStream(
          [...messages, ...retryTurns(first.text, `${RETRY_HINT} Problem: ${why}`)],
          FORMS_SYSTEM_PROMPT,
          opts.model,
          { signal: opts.signal, studioMessageId, onText }
        );
        const secondTruncated = second.finishReason === 'length';
        const retried = secondTruncated ? undefined : readReply(second.text, idSet);
        if (retried && retried.forms.length > 0) {
          outcome = retried;
          truncated = false;
        } else if (fallback) {
          outcome = fallback;
          truncated = false;
        } else {
          outcome = retried;
          truncated = secondTruncated;
        }
      }

      if (truncated) {
        if (ids.length > 1) {
          recordDiagnostic(
            'warn',
            'Form truncation split',
            `${servedBy(opts.model)}: ${ids.length} tasks`
          );
          const mid = Math.ceil(ids.length / 2);
          queue.unshift({ ids: ids.slice(0, mid) }, { ids: ids.slice(mid) });
          totalBatches++;
        } else
          failed.push({
            taskId: ids[0],
            reason: 'truncated',
            message: 'The reply for this task hit the output limit.',
          });
        continue;
      }
      if (!outcome || outcome.forms.length === 0) {
        for (const id of ids) failed.push({ taskId: id, reason: 'invalid' });
        diagnostics.push(...(outcome?.diagnostics ?? []));
        continue;
      }

      emit('validating');
      const fixed = fixAiForms({ forms: outcome.forms, variables: outcome.variables, ctx, known });
      diagnostics.push(...outcome.diagnostics, ...fixed.diagnostics);
      dictionary = fixed.variables;
      for (const form of fixed.forms) {
        aiForms.set(form.taskId, form);
        known.set(form.taskId, kindsOf(form.fields));
        doneFields += form.fields.length;
      }
      doneTasks += fixed.forms.length;
      for (const id of ids) if (!aiForms.has(id)) failed.push({ taskId: id, reason: 'missing' });
    } catch (error) {
      if (opts.signal?.aborted) throw error;
      firstError ??= error;
      const message = error instanceof Error ? error.message : String(error);
      // The next batch would meet the same error: stop and report what is left.
      for (const id of ids) failed.push({ taskId: id, reason: 'error', message });
      for (const rest of queue)
        for (const id of rest.ids) failed.push({ taskId: id, reason: 'error', message });
      queue.length = 0;
    }
  }

  const results: FormsProposal['results'] = [];
  for (const id of writing) {
    const ai = aiForms.get(id);
    if (!ai) continue;
    results.push({
      taskId: id,
      merge: mergeForm(stored[id], ai, {
        newId: opts.newId,
        now: opts.now ?? Date.now(),
        model: modelName,
        contextHash: ctx.hashes[id],
        force: opts.force,
      }),
    });
  }

  if (results.length === 0 && skipped.length === 0 && writing.length > 0) {
    if (firstError) throw firstError;
    throw new FormGenerationError('noForms', 'The AI did not produce a usable form.');
  }

  const merged = new Map(results.map((r) => [r.taskId, r.merge.spec]));
  const all = ctx.taskIds
    .map((id) => merged.get(id) ?? stored[id])
    .filter((f): f is FormSpec => Boolean(f));
  const issues = checkForms(all, ctx, dictionary);

  const dropped = diagnostics.filter((d) => d.level === 'warn');
  if (dropped.length) recordDiagnostic('warn', 'Form output repaired', summarize(dropped));
  recordDiagnostic(
    'info',
    'Forms generated',
    `${results.length}/${writing.length} tasks, ${doneFields} fields, ${totalBatches} call(s), ${issues.length} issue(s)`
  );
  emit('done');

  return {
    variables: dictionary.slice(0, FORM_LIMITS.variables),
    results,
    failed,
    skipped,
    issues,
    diagnostics,
    context: ctx,
  };
}

/** Rewrite the form of one User Task; the others stay as context. */
export function regenerateForm(
  graph: RichGraph,
  taskId: string,
  opts: FormGenOptions
): Promise<FormsProposal> {
  return generateForms(graph, { ...opts, taskIds: [taskId] });
}

/**
 * Parse and normalize a reply. `undefined` when it is not JSON at all. A reply that needed a
 * structural repair is accepted only when it holds a form for every task asked for, so a repair
 * can never hide a task that was cut off; otherwise the caller retries as for any unusable reply.
 */
export function readReply(text: string, taskIds: ReadonlySet<string>) {
  const parsed = parseReplyJson(text);
  if (!parsed) return undefined;
  const out = normalizeAiResult(parsed.value, { taskIds });
  if (!parsed.repaired) return out;
  if (![...taskIds].every((id) => out.forms.some((f) => f.taskId === id))) return undefined;
  out.diagnostics.push({
    level: 'info',
    message: 'Form reply repaired',
    detail: 'the JSON had a misplaced bracket or comma',
  });
  return out;
}
