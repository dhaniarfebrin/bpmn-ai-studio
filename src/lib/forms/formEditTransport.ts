import { t } from '../../i18n';
import { recordDiagnostic } from '../diagnostics';
import { scrubReply } from '../disclosure';
import { collectStream, retryTurns, type StreamProgress } from '../llmTransport';
import { newStudioMessageId } from '../studio/messageId';
import { flat } from '../promptText';
import type { UIMessage } from '../providers';
import { extractJson } from '../richGraphParse';
import { servedBy } from '../servedBy';
import {
  applyFormEdit,
  buildAliases,
  fieldKey,
  type Aliases,
  type EditTarget,
  type FormChange,
  type FormEditDiagnostic,
  type ProtectedField,
} from './formEditApply';
import { FormChangeError } from './formEditError';
import { isMutatingOp, parseFormEditOps, type FormEditOp } from './formEditOps';
import { FORM_EDIT_PROMPT } from './formEditSkill';
import { formTexts } from './formChatContext';
import { checkForms } from './formConsistency';
import { oneLine, type FormContext } from './formContext';
import { FormSpecSchema, isChoiceKind, type Field, type FormSpec } from './formSpec';
import type { FormIssue } from './formValidate';

/**
 * Changing forms with the model. `changeForms` sends the forms of the target tasks as a compact `[FORM]`
 * JSON view (short aliases, English keys, no ids or diagram data) plus the request, reads typed ops
 * back, applies them headless and checks the result. JSON mode stays the primary path; no tool calling.
 * It never writes storage: the result carries the new specs and the caller decides what to do with them.
 *
 * Pipeline: read the reply (one schema retry) -> `clarify` / `unsupported` are answers, not changes ->
 * apply (all or nothing) -> when the ops did not apply, ONE correction turn with `[PROBLEMS]`. Issues
 * the change adds are reported, never blocking: a form can be saved with them.
 */

const MAX_HISTORY = 5;
const MAX_SELECTION = 12;
const PROBLEM_LINES = 8;
const PROBLEM_CHARS = 200;
const ABORT_MESSAGE = 'Request aborted.';

export interface FormEditInput {
  /** The User Tasks the request may change, in the order the model sees them. */
  targets: readonly EditTarget[];
  /** Task names by id, for the "from" of a display field. */
  taskNames?: Readonly<Record<string, string>>;
  /** The user's request, as typed. */
  request: string;
  /** Ids of the fields picked in the form workspace. */
  selection?: readonly string[];
  /** The form open in the workspace; the target when the request names none. */
  focusTaskId?: string;
  /** Conversation lines, oldest first. */
  history?: readonly string[];
  /** The process, to report the issues a change adds; without it none are reported. */
  ctx?: FormContext;
  /** Stored forms of the other tasks, which the cross-form checks read. */
  otherForms?: readonly FormSpec[];
  model?: string;
  signal?: AbortSignal;
  studioMessageId?: string;
  onProgress?: (progress: StreamProgress) => void;
  /** Replaces the random ids of new fields, for tests. */
  idSource?: () => string;
}

export type FormChangeResult =
  | {
      kind: 'applied';
      /** The forms that changed, as stored specs. Empty when the forms already matched the request. */
      forms: FormSpec[];
      summary: string;
      changes: FormChange[];
      /** Fields the user had edited by hand that the change touched anyway. */
      touchedProtected: ProtectedField[];
      /** Task ids that had no form. */
      newForms: string[];
      /** Errors and warnings the change added; ones the forms already had are left out. */
      issues: FormIssue[];
      repairs: FormEditDiagnostic[];
      /** The first reply did not apply and a second one did the job. */
      corrected: boolean;
      /** Part of the request the ops cannot do, in words for the user. */
      unsupported?: string;
    }
  | { kind: 'clarify'; question: string; options: string[]; summary: string }
  | { kind: 'unsupported'; reason: string; summary: string };

export { FormChangeError, type FormChangeErrorCode } from './formEditError';

type View = Record<string, unknown>;

const cut = (text: string, max: number) => oneLine(text, max);

/** What the model reads for a condition value: option label for a choice, else the value as stored. */
function viewCond(
  field: Field,
  spec: FormSpec,
  taskId: string,
  aliases: Aliases
): View | undefined {
  const cond = field.showIf;
  if (!cond) return undefined;
  const ref = spec.fields.find((entry) => entry.key === cond.field);
  const ids = ref ? aliases.fieldOf.get(fieldKey(taskId, ref.id)) : undefined;
  const label = (value: string | number) =>
    ref && isChoiceKind(ref.kind)
      ? (ref.options?.find((option) => option.value === value)?.label ?? value)
      : value;
  const value = Array.isArray(cond.value)
    ? cond.value.map(label)
    : typeof cond.value === 'string'
      ? label(cond.value)
      : cond.value;
  return {
    field: ids ?? cond.field,
    op: cond.op,
    ...(value !== undefined ? { value: typeof value === 'string' ? cut(value, 80) : value } : {}),
  };
}

function viewField(
  field: Field,
  spec: FormSpec,
  target: EditTarget,
  aliases: Aliases,
  taskNames: Readonly<Record<string, string>>
): View {
  const view: View = {
    id: aliases.fieldOf.get(fieldKey(target.taskId, field.id)),
    key: field.key,
    kind: field.kind,
    label: cut(field.label, 80),
  };
  if (field.required) view.required = true;
  if (field.help) view.help = cut(field.help, 120);
  if (field.placeholder) view.placeholder = cut(field.placeholder, 80);
  if (field.width) view.width = field.width;
  if (field.format) view.format = field.format;
  if (field.defaultValue !== undefined)
    view.defaultValue =
      typeof field.defaultValue === 'string' ? cut(field.defaultValue, 80) : field.defaultValue;
  if (field.options) view.options = field.options.map((option) => cut(option.label, 80));
  if (field.rules) view.rules = field.rules;
  if (field.text) view.text = cut(field.text, 200);
  const showIf = viewCond(field, spec, target.taskId, aliases);
  if (showIf) view.showIf = showIf;
  const from = field.sourceTaskId ? taskNames[field.sourceTaskId] : undefined;
  if (field.kind === 'display' && from) view.from = cut(from, 80);
  return view;
}

/** The `[FORM]` JSON. Exported for the transport tests and the chat. */
export function formEditView(
  targets: readonly EditTarget[],
  aliases: Aliases,
  taskNames: Readonly<Record<string, string>> = {}
): string {
  const forms = targets.map((target) => {
    const spec = target.form;
    const view: View = { form: aliases.formOf.get(target.taskId), task: cut(target.task, 80) };
    if (target.lane) view.lane = cut(target.lane, 80);
    if (spec?.title) view.title = cut(spec.title, 80);
    view.fields = (spec?.fields ?? []).map((field) =>
      viewField(field, spec!, target, aliases, taskNames)
    );
    return view;
  });
  return JSON.stringify({ forms });
}

function selectionBlock(
  input: Pick<FormEditInput, 'targets' | 'selection' | 'focusTaskId'>,
  aliases: Aliases
): string {
  const lines: string[] = [];
  const picked = new Set(input.selection ?? []);
  for (const target of input.targets) {
    for (const field of target.form?.fields ?? []) {
      if (picked.has(field.id) && lines.length < MAX_SELECTION) {
        lines.push(
          `field ${aliases.fieldOf.get(fieldKey(target.taskId, field.id))} "${cut(field.label || field.kind, 80)}" of form ${aliases.formOf.get(target.taskId)}`
        );
      }
    }
  }
  if (lines.length === 0 && input.focusTaskId) {
    const target = input.targets.find((entry) => entry.taskId === input.focusTaskId);
    if (target)
      lines.push(
        `form ${aliases.formOf.get(target.taskId)} "${cut(target.task, 80)}" (open in the form workspace)`
      );
  }
  return lines.length ? `\n\n[SELECTION]\n${lines.join('\n')}` : '';
}

function historyBlock(history: readonly string[] | undefined): string {
  const lines = (history ?? [])
    .slice(-MAX_HISTORY)
    .map((line) => flat(line).slice(0, 300))
    .filter(Boolean);
  return lines.length ? `\n\n[HISTORY]\n${lines.join('\n')}` : '';
}

/** The user message: what varies per call, most stable first. */
export function formEditContent(
  input: FormEditInput,
  aliases: Aliases = buildAliases(input.targets)
): string {
  return `[FORM]\n${formEditView(input.targets, aliases, input.taskNames)}${selectionBlock(input, aliases)}${historyBlock(input.history)}\n\n[REQ]\n${input.request}`;
}

type Reply = { ops: FormEditOp[]; summary: string };
type Unusable = { error: string; truncated: boolean };

function readReply(text: string, finishReason: string | undefined): Reply | Unusable {
  if (finishReason === 'length') return { error: 'the reply was cut off', truncated: true };
  let value: unknown;
  try {
    value = JSON.parse(extractJson(text));
  } catch {
    return { error: 'the reply was not valid JSON', truncated: false };
  }
  const raw = (Array.isArray(value) ? { ops: value } : value) as {
    ops?: unknown;
    summary?: unknown;
  } | null;
  if (!raw || typeof raw !== 'object')
    return { error: 'the reply was not a JSON object', truncated: false };
  const parsed = parseFormEditOps(raw.ops);
  if (!parsed.ok) return { error: parsed.error.replace(/^(\d+)\./gm, 'ops.$1.'), truncated: false };
  if (parsed.ops.length === 0)
    return { error: 'ops is empty: give the ops, or a clarify op', truncated: false };
  return { ops: parsed.ops, summary: typeof raw.summary === 'string' ? raw.summary.trim() : '' };
}

const isReply = (value: Reply | Unusable): value is Reply => 'ops' in value;

const RETRY_HINT =
  'Your last response was not usable. Output ONLY the raw JSON object {"ops":[...],"summary":"..."} - no fences, no prose.';
const TRUNCATION_HINT =
  'Your previous output was cut off by the output limit. Return the complete JSON object again, shorter: fewer ops, no extra text.';

const issueKey = (issue: FormIssue) =>
  `${issue.code}|${issue.taskId}|${issue.fieldKey ?? ''}|${issue.message}`;

/** Every form after the change: the targets as they stand, the other tasks' forms as stored. */
function allForms(input: FormEditInput, targetForms: ReadonlyMap<string, FormSpec>): FormSpec[] {
  const own = new Set(input.targets.map((target) => target.taskId));
  return [
    ...(input.otherForms ?? []).filter((form) => !own.has(form.taskId)),
    ...targetForms.values(),
  ];
}

function checkAll(input: FormEditInput, targetForms: ReadonlyMap<string, FormSpec>): FormIssue[] {
  return input.ctx ? checkForms(allForms(input, targetForms), input.ctx) : [];
}

type Outcome = { done: FormChangeResult } | { problems: string[] };

/**
 * One reading of a reply. `clarify` beats every other op: nothing is applied when the model is unsure.
 * `unsupported` next to changes is reported with them. Never partial: the ops apply together or not at all.
 */
function conclude(
  reply: Reply,
  input: FormEditInput,
  aliases: Aliases,
  baseline: Set<string>
): Outcome {
  // Names the user knows stay as written in the reply: the forms before and after, and the tasks.
  const keep = [
    ...formTexts(
      Object.fromEntries(
        input.targets.flatMap((target) => (target.form ? [[target.taskId, target.form]] : []))
      )
    ),
    ...input.targets.map((target) => target.task),
  ];
  const say = (text: string, extra: readonly string[] = []) =>
    scrubReply(text, [...keep, ...extra]);

  const clarify = reply.ops.find((op) => op.op === 'clarify');
  if (clarify) {
    return {
      done: {
        kind: 'clarify',
        question: say(clarify.question),
        options: (clarify.options ?? []).map((option) => say(option)),
        summary: say(reply.summary),
      },
    };
  }
  const changes = reply.ops.filter(isMutatingOp);
  if (changes.length === 0) {
    const reasons = reply.ops.flatMap((op) => (op.op === 'unsupported' ? [say(op.reason)] : []));
    return {
      done: { kind: 'unsupported', reason: reasons.join(' '), summary: say(reply.summary) },
    };
  }

  const applied = applyFormEdit(input.targets, aliases, changes, { newId: input.idSource });
  if (!applied.ok) {
    const name = changes[applied.opIndex]?.op ?? 'op';
    return { problems: [`op ${applied.opIndex + 1} (${name}): ${applied.text}`] };
  }
  const invalid = applied.forms.find((form) => !FormSpecSchema.safeParse(form).success);
  if (invalid)
    return {
      problems: [
        `the form of ${aliases.formOf.get(invalid.taskId) ?? 'a task'} is not valid after the ops`,
      ],
    };

  const after = new Map(
    input.targets
      .map((target) => [target.taskId, target.form] as const)
      .filter((entry): entry is [string, FormSpec] => entry[1] !== undefined)
  );
  for (const form of applied.forms) after.set(form.taskId, form);
  const issues = checkAll(input, after).filter((issue) => !baseline.has(issueKey(issue)));
  const afterTexts = formTexts(
    Object.fromEntries(applied.forms.map((form) => [form.taskId, form]))
  );
  const unsupported = reply.ops.flatMap((op) =>
    op.op === 'unsupported' ? [say(op.reason, afterTexts)] : []
  );
  return {
    done: {
      kind: 'applied',
      forms: applied.forms,
      summary: say(reply.summary, afterTexts),
      changes: applied.changes,
      touchedProtected: applied.touchedProtected,
      newForms: applied.newForms,
      issues,
      repairs: applied.diagnostics,
      corrected: false,
      ...(unsupported.length > 0 ? { unsupported: unsupported.join(' ') } : {}),
    },
  };
}

const problemsBlock = (problems: string[]) =>
  `[PROBLEMS]\n${problems
    .slice(0, PROBLEM_LINES)
    .map((line) => `- ${flat(line).slice(0, PROBLEM_CHARS)}`)
    .join('\n')}`;

function throwIfAborted(signal: AbortSignal | undefined) {
  if (signal?.aborted) throw new Error(ABORT_MESSAGE);
}

/**
 * Asks the model for a change to the forms of the target tasks and applies it. Resolves with the new specs,
 * or with the model's question (`clarify`) or refusal (`unsupported`). Rejects with a `FormChangeError` when
 * no reply is usable or applies, and with the provider's error when the call fails.
 */
export async function changeForms(input: FormEditInput): Promise<FormChangeResult> {
  const { signal } = input;
  // One id for the call and its retry when the caller gave none.
  const studioMessageId = input.studioMessageId ?? newStudioMessageId();
  for (const target of input.targets) {
    if (target.form && !FormSpecSchema.safeParse(target.form).success) {
      throw new FormChangeError('input', 'The stored forms could not be read.');
    }
  }
  const aliases = buildAliases(input.targets);
  const baseline = new Set(
    checkAll(
      input,
      new Map(
        input.targets.flatMap((target) =>
          target.form ? [[target.taskId, target.form] as const] : []
        )
      )
    ).map(issueKey)
  );
  const messages: UIMessage[] = [{ role: 'user', content: formEditContent(input, aliases) }];
  const call = (turns: UIMessage[], json: boolean) =>
    collectStream(turns, FORM_EDIT_PROMPT, input.model, {
      signal,
      studioMessageId,
      json,
      onProgress: input.onProgress,
    });

  throwIfAborted(signal);
  const first = await call(messages, true);
  let reply = readReply(first.text, first.finishReason);
  let text = first.text;
  if (!isReply(reply)) {
    throwIfAborted(signal);
    recordDiagnostic(
      'warn',
      'Form change schema retry',
      `${servedBy(input.model)}: ${flat(reply.error).slice(0, 200)}`
    );
    const hint = reply.truncated
      ? TRUNCATION_HINT
      : `${RETRY_HINT} Problem: ${flat(reply.error).slice(0, 400)}`;
    // Plain text, like the graph's schema retry: JSON mode just returned something unusable.
    const retry = await call([...messages, ...retryTurns(first.text, hint)], false);
    reply = readReply(retry.text, retry.finishReason);
    text = retry.text;
    if (!isReply(reply)) {
      if (reply.truncated) throw new FormChangeError('truncated', t('errors.tooLarge'));
      throw new FormChangeError('invalid', 'The AI did not return usable form changes.');
    }
  }

  const outcome = conclude(reply, input, aliases, baseline);
  if ('done' in outcome) return outcome.done;

  throwIfAborted(signal);
  recordDiagnostic(
    'warn',
    'Form change correction',
    `${servedBy(input.model)}: ${flat(outcome.problems[0] ?? '').slice(0, 200)}`
  );
  const hint = `${problemsBlock(outcome.problems)}\n\nNothing was applied. Reply with the complete corrected JSON object {"ops":[...],"summary":"..."}.`;
  const second = await call([...messages, ...retryTurns(text, hint)], true);
  const fixed = readReply(second.text, second.finishReason);
  if (!isReply(fixed)) {
    if (fixed.truncated) throw new FormChangeError('truncated', t('errors.tooLarge'));
    throw new FormChangeError('invalid', 'The AI did not return usable form changes.');
  }
  const again = conclude(fixed, input, aliases, baseline);
  if ('problems' in again)
    throw new FormChangeError('apply', again.problems[0] ?? 'The ops do not apply.');
  return again.done.kind === 'applied' ? { ...again.done, corrected: true } : again.done;
}
