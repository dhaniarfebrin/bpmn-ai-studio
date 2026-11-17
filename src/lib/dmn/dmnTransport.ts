import { t } from '../../i18n';
import type { ExecutionTarget } from '../bpmnModdle';
import { recordDiagnostic } from '../diagnostics';
import { scrubReply } from '../disclosure';
import { collectStream, retryTurns, type StreamProgress } from '../llmTransport';
import { newStudioMessageId } from '../studio/messageId';
import { flat } from '../promptText';
import type { UIMessage } from '../providers';
import { extractJson } from '../richGraphParse';
import { servedBy } from '../servedBy';
import { DmnChangeError } from './dmnChangeError';
import { applyDmnOps, type ChangedIds, type CreatedId } from './dmnApply';
import type { IdSource } from './dmnIds';
import { type DmnElement, emptyDefinitions, parseDmn, serializeDmn } from './dmnModdle';
import { normalizeDmnOps, type NormalizeDiagnostic } from './dmnNormalize';
import { type DmnOp, isMutatingOp, parseDmnOps } from './dmnOps';
import { type DmnProjection, projectDmn } from './dmnProject';
import { dmnSelectionBlock, resolveDmnSelection, selectedDecisionIds, type ResolvedDmnSelection } from './dmnSelection';
import { dmnSystemPrompt } from './dmnSkill';
import { applyDmnTarget } from './dmnTarget';
import { type DmnIssue, validateDmn } from './dmnValidate';

/**
 * Changing decisions with the model. `changeDecisions` sends the decisions as a compact `[DMN]` JSON
 * view plus the request, reads typed ops back, repairs the cells, applies the batch headless and checks
 * the result. JSON mode stays the primary path; no tool calling. It never writes storage: the result
 * carries the new XML and the caller decides what to do with it. Engine data and the diagram layout never reach
 * the model, and an element the ops do not touch keeps its XML.
 *
 * Pipeline: read the reply (one schema retry) -> `clarify` / `unsupported` are answers, not changes
 * -> normalise cells -> apply (all or nothing) -> validate -> when the ops did not apply or made new
 * errors, ONE correction turn with `[PROBLEMS]` -> apply what comes back and report the issues left.
 */

/** Decisions above this count, or a projection above `MAX_PROJECTION_CHARS`, are sent as an outline except those in scope. */
export const MAX_DETAILED_DECISIONS = 12;
export const MAX_PROJECTION_CHARS = 24_000;
const MAX_HISTORY = 5;
const MAX_VARIABLES = 60;
const PROBLEM_LINES = 8;
const PROBLEM_CHARS = 200;
const ABORT_MESSAGE = 'Request aborted.';

export interface DmnChangeInput {
  /** The decisions as stored; none (null or empty) starts a new file. */
  xml: string | null;
  target: ExecutionTarget;
  /** The user's request, as typed. */
  request: string;
  /** Ids picked in the workspace: decisions, input data, rule rows, columns. */
  selection?: readonly string[];
  /** Process variable names, from the forms, so a new decision fits the process. */
  variables?: readonly string[];
  /** Conversation lines, oldest first. */
  history?: readonly string[];
  /** Name of a new decisions file. */
  name?: string;
  model?: string;
  signal?: AbortSignal;
  studioMessageId?: string;
  onProgress?: (progress: StreamProgress) => void;
  /** Replaces the random ids of new rows and columns, for tests. */
  idSource?: IdSource;
}

export type DmnChangeResult =
  | {
      kind: 'applied';
      /** The decisions after the change, written for the target. */
      xml: string;
      summary: string;
      created: CreatedId[];
      changed: ChangedIds;
      removed: string[];
      /** Errors and warnings the change added; ones the file already had are left out. */
      issues: DmnIssue[];
      /** Cells the app repaired before applying. */
      repairs: NormalizeDiagnostic[];
      /** The first reply did not apply or made errors, and a second one did the job. */
      corrected: boolean;
      /** Part of the request the ops cannot do, in words for the user. */
      unsupported?: string;
    }
  | { kind: 'clarify'; question: string; options: string[]; summary: string }
  | { kind: 'unsupported'; reason: string; summary: string };

export { DmnChangeError, type DmnChangeErrorCode } from './dmnChangeError';

/**
 * The `[DMN]` text. Up to `MAX_DETAILED_DECISIONS` decisions (and `MAX_PROJECTION_CHARS`) go in whole. Above
 * that only the decisions in scope do: the selected ones, the ones the request names, and what they
 * read. The rest is an outline (id, name, kind, requirements), so every id the model may need exists.
 */
export function projectionFor(projection: DmnProjection, selection: ResolvedDmnSelection | undefined, request: string): string {
  const full = JSON.stringify(projection);
  if (projection.decisions.length <= MAX_DETAILED_DECISIONS && full.length <= MAX_PROJECTION_CHARS) return full;
  const byId = new Map(projection.decisions.map((decision) => [decision.id, decision]));
  const scope = new Set(selectedDecisionIds(selection));
  const spoken = request.toLowerCase();
  for (const decision of projection.decisions) if (decision.name && spoken.includes(decision.name.toLowerCase())) scope.add(decision.id);
  for (const id of [...scope]) for (const needed of byId.get(id)?.requires.decisions ?? []) scope.add(needed);
  let detailed = 0;
  const decisions = projection.decisions.map((decision) => {
    if (scope.has(decision.id) && detailed < MAX_DETAILED_DECISIONS) {
      detailed += 1;
      return decision;
    }
    return { id: decision.id, name: decision.name, logic: decision.logic, requires: decision.requires };
  });
  return JSON.stringify({ ...projection, decisions });
}

const oneLine = (text: string, max: number) => flat(text).slice(0, max);

function variablesBlock(variables: readonly string[] | undefined): string {
  const names = [...new Set((variables ?? []).map((name) => oneLine(name, 80)).filter(Boolean))].slice(0, MAX_VARIABLES);
  return names.length ? `\n\n[VARIABLES]\n${names.join(', ')}` : '';
}

function historyBlock(history: readonly string[] | undefined): string {
  const lines = (history ?? []).slice(-MAX_HISTORY).map((line) => oneLine(line, 300)).filter(Boolean);
  return lines.length ? `\n\n[HISTORY]\n${lines.join('\n')}` : '';
}

/** The user message: what varies per call, most stable first. Exported for the transport tests and the later router. */
export function dmnContent(
  definitions: DmnElement,
  target: ExecutionTarget,
  input: Pick<DmnChangeInput, 'request' | 'selection' | 'variables' | 'history'>,
): string {
  const selection = resolveDmnSelection(input.selection ?? [], definitions);
  const view = projectionFor(projectDmn(definitions, target), selection, input.request);
  return `[DMN]\n${view}${variablesBlock(input.variables)}${historyBlock(input.history)}${dmnSelectionBlock(definitions, selection)}\n\n[REQ]\n${input.request}`;
}

type Reply = { ops: DmnOp[]; summary: string };
type Unusable = { error: string; truncated: boolean };

function readReply(text: string, finishReason: string | undefined): Reply | Unusable {
  if (finishReason === 'length') return { error: 'the reply was cut off', truncated: true };
  let value: unknown;
  try {
    value = JSON.parse(extractJson(text));
  } catch {
    return { error: 'the reply was not valid JSON', truncated: false };
  }
  const raw = (Array.isArray(value) ? { ops: value } : value) as { ops?: unknown; summary?: unknown } | null;
  if (!raw || typeof raw !== 'object') return { error: 'the reply was not a JSON object', truncated: false };
  const parsed = parseDmnOps(raw.ops);
  if (!parsed.ok) return { error: parsed.error.replace(/^(\d+)\./gm, 'ops.$1.'), truncated: false };
  if (parsed.ops.length === 0) return { error: 'ops is empty: give the ops, or a clarify op', truncated: false };
  return { ops: parsed.ops, summary: typeof raw.summary === 'string' ? raw.summary.trim() : '' };
}

const isReply = (value: Reply | Unusable): value is Reply => 'ops' in value;

const RETRY_HINT =
  'Your last response was not usable. Output ONLY the raw JSON object {"ops":[...],"summary":"..."} - no fences, no prose.';
const TRUNCATION_HINT =
  'Your previous output was cut off by the output limit. Return the complete JSON object again, shorter: fewer rows per decision, no notes.';

// Warnings the model can fix with one more reply; a new one is sent back like an error. Their key leaves the text out,
// so renaming the decision does not make a known warning new.
const CORRECTABLE = new Set(['hit-policy-no-output-values']);

const issueKey = (issue: DmnIssue) =>
  CORRECTABLE.has(issue.code) ? `${issue.code}|${issue.ids.join(',')}` : `${issue.code}|${issue.ids.join(',')}|${issue.text}`;

// Names the user knows, so the disclosure filter leaves them alone in the reply.
function keepNames(definitions: DmnElement, target: ExecutionTarget): string[] {
  const projection = projectDmn(definitions, target);
  const names: string[] = [];
  for (const decision of projection.decisions) {
    names.push(decision.name ?? '', decision.literal?.variable ?? '');
    for (const input of decision.table?.inputs ?? []) names.push(input.label ?? '', input.expr);
    for (const output of decision.table?.outputs ?? []) names.push(output.label ?? '', output.name ?? '');
  }
  for (const data of projection.inputData) names.push(data.name ?? '');
  return names.filter(Boolean);
}

type Outcome =
  | { done: DmnChangeResult }
  // The batch did not apply, or made errors that a second reply may avoid.
  | { problems: string[]; accept: () => Promise<DmnChangeResult> };

/**
 * One reading of a reply. `clarify` beats every other op: nothing is applied when the model is unsure.
 * `unsupported` next to changes is reported with them. Never partial: the ops apply together or not at all.
 */
async function conclude(reply: Reply, input: DmnChangeInput, load: () => Promise<DmnElement>, baseline: Set<string>): Promise<Outcome> {
  const { target } = input;
  const definitions = await load();
  // Names the user knows stay as written in the reply; read again after the change for the new ones.
  const say = (text: string) => scrubReply(text, keepNames(definitions, target));

  const clarify = reply.ops.find((op) => op.op === 'clarify');
  if (clarify) {
    return { done: { kind: 'clarify', question: say(clarify.question), options: (clarify.options ?? []).map(say), summary: say(reply.summary) } };
  }
  const changes = reply.ops.filter(isMutatingOp);
  if (changes.length === 0) {
    const reasons = reply.ops.flatMap((op) => (op.op === 'unsupported' ? [say(op.reason)] : []));
    return { done: { kind: 'unsupported', reason: reasons.join(' '), summary: say(reply.summary) } };
  }

  const { ops, diagnostics } = normalizeDmnOps(changes, definitions);
  if (diagnostics.length > 0) {
    recordDiagnostic('info', 'DMN cells repaired', diagnostics.slice(0, 8).map((d) => `${d.code}: ${d.text}`).join('; '));
  }
  const applied = applyDmnOps(definitions, ops, input.idSource);
  if (!applied.ok) {
    const { error } = applied;
    const name = ops[error.opIndex]?.op ?? 'op';
    return { problems: [`op ${error.opIndex + 1} (${name}): ${error.text}`], accept: () => { throw new DmnChangeError('apply', error.text); } };
  }
  applyDmnTarget(definitions, target);
  const issues = validateDmn(definitions, target).filter((issue) => !baseline.has(issueKey(issue)));
  const errors = issues.filter((issue) => issue.severity === 'error' || CORRECTABLE.has(issue.code));
  const unsupported = reply.ops.flatMap((op) => (op.op === 'unsupported' ? [say(op.reason)] : []));
  const finish = async (): Promise<DmnChangeResult> => ({
    kind: 'applied',
    xml: await serializeDmn(definitions),
    summary: say(reply.summary),
    created: applied.created,
    changed: applied.changed,
    removed: applied.removed,
    issues,
    repairs: diagnostics,
    corrected: false,
    ...(unsupported.length > 0 ? { unsupported: unsupported.join(' ') } : {}),
  });
  if (errors.length === 0) return { done: await finish() };
  return { problems: errors.map((issue) => `${issue.code}: ${issue.text}`), accept: finish };
}

const problemsBlock = (problems: string[]) =>
  `[PROBLEMS]\n${problems.slice(0, PROBLEM_LINES).map((line) => `- ${oneLine(line, PROBLEM_CHARS)}`).join('\n')}`;

function throwIfAborted(signal: AbortSignal | undefined) {
  if (signal?.aborted) throw new Error(ABORT_MESSAGE);
}

/**
 * Asks the model for a change to the decisions and applies it. Resolves with the new XML, or with the
 * model's question (`clarify`) or refusal (`unsupported`). Rejects with a `DmnChangeError` when no reply
 * is usable or applies, and with the provider's error when the call fails.
 */
export async function changeDecisions(input: DmnChangeInput): Promise<DmnChangeResult> {
  const { target, signal } = input;
  // One id for the call and its retry when the caller gave none.
  const studioMessageId = input.studioMessageId ?? newStudioMessageId();
  const hasFile = Boolean(input.xml?.trim());
  const load = async (): Promise<DmnElement> => {
    if (!hasFile) return emptyDefinitions(target, input.name?.trim() || 'Decisions');
    try {
      return (await parseDmn(input.xml as string, target)).definitions;
    } catch (error) {
      throw new DmnChangeError('input', 'The stored decisions could not be read.', error);
    }
  };
  const base = await load();
  const baseline = new Set(validateDmn(base, target).map(issueKey));
  const messages: UIMessage[] = [{ role: 'user', content: dmnContent(base, target, input) }];
  const system = dmnSystemPrompt(target);
  const call = (turns: UIMessage[], json: boolean) =>
    collectStream(turns, system, input.model, { signal, studioMessageId, json, onProgress: input.onProgress });

  throwIfAborted(signal);
  const first = await call(messages, true);
  let reply = readReply(first.text, first.finishReason);
  let text = first.text;
  if (!isReply(reply)) {
    throwIfAborted(signal);
    recordDiagnostic('warn', 'DMN schema retry', `${servedBy(input.model)}: ${oneLine(reply.error, 200)}`);
    const hint = reply.truncated ? TRUNCATION_HINT : `${RETRY_HINT} Problem: ${oneLine(reply.error, 400)}`;
    // Plain text, like the graph's schema retry: JSON mode just returned something unusable.
    const retry = await call([...messages, ...retryTurns(first.text, hint)], false);
    reply = readReply(retry.text, retry.finishReason);
    text = retry.text;
    if (!isReply(reply)) {
      if (reply.truncated) throw new DmnChangeError('truncated', t('errors.tooLarge'));
      throw new DmnChangeError('invalid', 'The AI did not return usable decision changes.');
    }
  }

  const outcome = await conclude(reply, input, load, baseline);
  if ('done' in outcome) return outcome.done;

  throwIfAborted(signal);
  recordDiagnostic('warn', 'DMN correction', `${servedBy(input.model)}: ${oneLine(outcome.problems[0] ?? '', 200)}`);
  const hint = `${problemsBlock(outcome.problems)}\n\nNothing was applied. Reply with the complete corrected JSON object {"ops":[...],"summary":"..."}.`;
  const second = await call([...messages, ...retryTurns(text, hint)], true);
  const fixed = readReply(second.text, second.finishReason);
  if (!isReply(fixed)) {
    if (fixed.truncated) throw new DmnChangeError('truncated', t('errors.tooLarge'));
    throw new DmnChangeError('invalid', 'The AI did not return usable decision changes.');
  }
  const again = await conclude(fixed, input, load, baseline);
  if ('done' in again) {
    return again.done.kind === 'applied' ? { ...again.done, corrected: true } : again.done;
  }
  // Errors remain after the one correction: apply and report them. A batch that does not apply is a failure.
  const result = await again.accept();
  return result.kind === 'applied' ? { ...result, corrected: true } : result;
}
