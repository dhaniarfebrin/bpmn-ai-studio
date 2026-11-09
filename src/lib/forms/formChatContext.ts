import { t, withLocale } from '../../i18n';
import type { RichGraph } from '../richGraphSchema';
import type { ResolvedSelection } from '../selectionContext';
import { buildFormContext, oneLine, staleTaskIds, type TaskContext } from './formContext';
import { normalizeTaskName } from './formStorage';
import type { Cond, Field, FieldKind, FormSpec } from './formSpec';

/**
 * The [FORMS] block of an answer call: which User Tasks have a form and, for the task the user means,
 * its fields. Built by code from the stored forms, never by the model. Labels are the user's or the
 * AI's text, so each one goes through `oneLine`; kind and status words are fixed English.
 */

export type FormStatus = 'none' | 'ai' | 'edited' | 'stale';

/** Fields the user wrote or changed; a regenerate keeps these. */
export const editedFieldCount = (form: FormSpec): number =>
  form.fields.filter((f) => f.origin === 'user' || f.edited).length;

export function statusOf(form: FormSpec | undefined, stale: boolean): FormStatus {
  if (!form) return 'none';
  if (stale) return 'stale';
  // A form the user started blank, or emptied, is theirs even before it has a field of their own.
  return editedFieldCount(form) > 0 || form.fields.length === 0 ? 'edited' : 'ai';
}

/** Input fields of a form, not headings, dividers or notes. */
export const countFields = (form: FormSpec | undefined): number =>
  form
    ? form.fields.filter((f) => f.kind !== 'section' && f.kind !== 'divider' && f.kind !== 'info')
        .length
    : 0;

/** The stored forms of the open diagram, as `loadForms()` and `isFormsWriteBlocked()` return them. */
export interface FormsInput {
  forms: Readonly<Record<string, FormSpec>>;
  /** Entries that exist but cannot be read here (a newer form version, or damaged). */
  kept?: Readonly<Record<string, unknown>>;
  /** The record belongs to a newer build: nothing can be said about forms. */
  newer?: boolean;
}

export interface FormsBlockInput {
  graph: RichGraph;
  stored: FormsInput;
  /** Task ids with an AI draft that waits for Apply or Discard. */
  reviewIds?: readonly string[];
  selection?: ResolvedSelection;
  /** The form open in the workspace: it is always listed with its fields; the picked fields read "selected". */
  focus?: { taskId: string; fieldIds: readonly string[] };
  prompt: string;
}

// "-nya" is how people write it casually: "formnya", "isiannya".
export const FORM_RE = /\b(forms?|formulir|fields?|isian|kolom)(?:nya)?\b/i;
const KEYS_RE = /\b(variables?|variabel|keys?|kunci)\b/i;

const MAX_SUMMARY_TASKS = 40;
const MAX_DETAIL_TASKS = 3;
const MAX_FIELDS = 25;
const MAX_OPTIONS = 8;
const MAX_DETAIL_CHARS = 6000;

const KIND_WORDS: Record<FieldKind, string> = {
  text: 'short text',
  textarea: 'paragraph',
  number: 'number',
  currency: 'currency',
  date: 'date',
  boolean: 'yes/no',
  select: 'dropdown',
  radio: 'single choice',
  checklist: 'checkboxes',
  file: 'file upload',
  display: 'from an earlier step',
  section: 'section',
  divider: 'divider',
  info: 'note',
};

const plural = (n: number, one: string, other: string) => (n === 1 ? `1 ${one}` : `${n} ${other}`);

// Words and digits only, so punctuation around a task name in a prompt does not hide it.
const words = (text: string): string =>
  ` ${normalizeTaskName(text).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

const condWord = (op: Cond['op']): string => withLocale('en', () => t(`forms.cond.${op}`));

const selectedIds = (selection: ResolvedSelection | undefined): Set<string> =>
  new Set((selection?.refs ?? []).flatMap((ref) => (ref.kind === 'element' ? [ref.id] : [])));

function valueWord(form: FormSpec, cond: Cond): string {
  if (cond.value === undefined) return '';
  const target = form.fields.find((f) => f.key === cond.field);
  const one = (v: string | number | boolean): string => {
    if (typeof v === 'boolean') return v ? 'yes' : 'no';
    const option = target?.options?.find((o) => o.value === v);
    return `"${oneLine(String(option ? option.label : v), 40)}"`;
  };
  return Array.isArray(cond.value) ? cond.value.map(one).join(' | ') : one(cond.value);
}

function fieldLine(
  n: number,
  field: Field,
  form: FormSpec,
  sourceName: (id: string) => string | undefined,
  keys: boolean,
  picked: boolean
): string {
  let line = `${n}. "${oneLine(field.label, 80)}" ${KIND_WORDS[field.kind]}`;
  if (field.kind === 'display') {
    const source = field.sourceTaskId ? sourceName(field.sourceTaskId) : undefined;
    if (source) line += `: "${oneLine(source, 60)}"`;
  }
  const flags: string[] = [];
  if (field.required) flags.push('required');
  if (field.readOnly) flags.push('read-only');
  if (picked) flags.push('selected');
  if (flags.length) line += `, ${flags.join(', ')}`;
  if (field.options?.length) {
    const shown = field.options.slice(0, MAX_OPTIONS).map((o) => oneLine(o.label, 40));
    const more = field.options.length - shown.length;
    line += ` (${shown.join(' | ')}${more > 0 ? ` | +${more} more` : ''})`;
  }
  if (field.showIf) {
    const other = form.fields.find((f) => f.key === field.showIf!.field);
    const name = other ? oneLine(other.label, 60) : 'another field';
    const value = valueWord(form, field.showIf);
    line += `, shown if "${name}" ${condWord(field.showIf.op)}${value ? ` ${value}` : ''}`;
  }
  if (keys) line += ` (${field.key})`;
  return line;
}

function detailOf(
  task: TaskContext,
  form: FormSpec,
  graph: RichGraph,
  keys: boolean,
  pickedIds: ReadonlySet<string>
): string[] {
  const nameOf = (id: string) => graph.elements.find((e) => e.id === id)?.name || undefined;
  const lines = [`Fields of "${oneLine(task.name, 80)}":`];
  // Dividers and notes collect nothing; a section is listed as a heading and is not numbered.
  const fields = form.fields.filter((f) => f.kind !== 'divider' && f.kind !== 'info');
  let n = 0;
  for (const field of fields.slice(0, MAX_FIELDS)) {
    const picked = pickedIds.has(field.id);
    if (field.kind === 'section')
      lines.push(`section: "${oneLine(field.label, 80)}"${picked ? ', selected' : ''}`);
    else lines.push(fieldLine((n += 1), field, form, nameOf, keys, picked));
  }
  if (fields.length > MAX_FIELDS) lines.push(`(${fields.length - MAX_FIELDS} more fields not listed)`);
  return lines;
}

/** User Tasks whose name appears in the prompt (words only, case and accents ignored), in flow order. */
export function tasksNamedIn<T extends { name: string }>(tasks: readonly T[], prompt: string): T[] {
  const text = words(prompt);
  return tasks.filter((task) => {
    const name = words(task.name);
    return name.trim() !== '' && text.includes(name);
  });
}

/** Tasks whose fields are sent: the selected User Tasks, else the ones named in the request, else all on a forms question. */
function targets(
  tasks: readonly TaskContext[],
  selection: ResolvedSelection | undefined,
  prompt: string
): { ids: Set<string>; all: boolean } {
  const selected = selectedIds(selection);
  const picked = tasks.filter((task) => selected.has(task.id));
  if (picked.length > 0)
    return { ids: new Set(picked.slice(0, MAX_DETAIL_TASKS).map((task) => task.id)), all: false };
  const named = tasksNamedIn(tasks, prompt);
  if (named.length > 0)
    return { ids: new Set(named.slice(0, MAX_DETAIL_TASKS).map((task) => task.id)), all: false };
  return { ids: new Set(), all: FORM_RE.test(prompt) };
}

/** Every text of the stored forms that a reply may quote: field labels, keys and option labels. */
export function formTexts(forms: Readonly<Record<string, FormSpec>>): string[] {
  return Object.values(forms).flatMap((form) =>
    form.fields.flatMap((f) => [f.label, f.key, ...(f.options ?? []).map((o) => o.label)])
  );
}

/**
 * The [FORMS] block, without surrounding blank lines. Empty when the diagram has no User Task or the
 * stored forms belong to a newer build (the prompt rule then says nothing can be said about forms).
 */
export function formsChatBlock({
  graph,
  stored,
  reviewIds = [],
  selection,
  focus,
  prompt,
}: FormsBlockInput): string {
  if (stored.newer) return '';
  const ctx = buildFormContext(graph);
  if (ctx.tasks.length === 0) return '';
  const stale = new Set(staleTaskIds(ctx, stored.forms));
  const review = new Set(reviewIds);
  const kept = stored.kept ?? {};
  const selected = selectedIds(selection);

  const lines = ['[FORMS]', "User Tasks in flow order and their forms. Labels are the user's text."];
  for (const task of ctx.tasks.slice(0, MAX_SUMMARY_TASKS)) {
    const form = stored.forms[task.id];
    const lane = task.lane ? ` (${oneLine(task.lane, 40)})` : '';
    const state: string[] = [];
    if (form) {
      state.push('form', plural(countFields(form), 'field', 'fields'));
      state.push(statusOf(form, false) === 'ai' ? 'written by AI' : 'edited');
      if (stale.has(task.id)) state.push('outdated');
      if (form.meta.locked) state.push('kept as it is');
    } else if (task.id in kept) state.push('form exists (cannot be shown here)');
    else state.push('no form');
    if (review.has(task.id)) state.push('AI draft waiting for review');
    if (selected.has(task.id)) state.push('selected');
    lines.push(`- "${oneLine(task.name, 80)}"${lane}: ${state.join(', ')}`);
  }
  if (ctx.tasks.length > MAX_SUMMARY_TASKS)
    lines.push(`(+${ctx.tasks.length - MAX_SUMMARY_TASKS} more User Tasks)`);

  const { ids, all } = targets(ctx.tasks, selection, prompt);
  if (focus) ids.add(focus.taskId);
  const focusFields = new Set(focus?.fieldIds ?? []);
  const keys = KEYS_RE.test(prompt);
  let used = 0;
  let omitted = 0;
  for (const task of ctx.tasks) {
    const form = stored.forms[task.id];
    if (!form || !(all || ids.has(task.id))) continue;
    const detail = detailOf(
      task,
      form,
      graph,
      keys,
      task.id === focus?.taskId ? focusFields : new Set()
    );
    const size = detail.join('\n').length;
    if (used + size > MAX_DETAIL_CHARS) {
      omitted += 1;
      continue;
    }
    used += size;
    lines.push(...detail);
  }
  if (omitted > 0) lines.push(`(fields of ${omitted} more forms not listed; ask about one task)`);
  return lines.join('\n');
}
