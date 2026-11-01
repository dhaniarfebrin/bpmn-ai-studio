import { z } from 'zod';
import type { EditTarget, FormChange, ProtectedField } from '../src/lib/forms/formEditApply';
import {
  FIELD_KINDS,
  FormSpecSchema,
  createFormSpec,
  keyFromLabel,
  uniqueKey,
  type Field,
  type FormSpec,
} from '../src/lib/forms/formSpec';
import type { RichGraph } from '../src/lib/richGraphSchema';
import { renderHealth, type Locale, type RunHead, type RunHealth } from './precision';

// Pure scoring for the live form-chat eval: the form change call, the router for form requests, the create path
// and one answer. No provider, no I/O: formEdit.eval.test.ts runs the live cases and, without a key, the same
// scoring on canned replies. Metrics are rule based (no model as judge): see eval/README.md, "Forms in the chat".

// ---- dataset ---------------------------------------------------------------

const FieldDef = z.strictObject({
  label: z.string().min(1),
  kind: z.enum(FIELD_KINDS),
  required: z.boolean().optional(),
  options: z.array(z.string().min(1)).optional(),
  /** A hand-written field (origin `user`); the others are written by the AI. */
  user: z.boolean().optional(),
});

const Regex = z.string().min(1);

const FieldExpect = z.strictObject({
  /** User Task name. */
  task: z.string().min(1),
  /** Regex on the label the field has after the change. */
  label: Regex,
  /** Regex the label must NOT match (a label in the wrong language). */
  notLabel: Regex.optional(),
  required: z.boolean().optional(),
  fieldKind: z.enum(FIELD_KINDS).optional(),
  /** A text field with `format: email`, or the email preset. */
  email: z.boolean().optional(),
  /** The option labels after the change, as a set. */
  options: z.array(z.string()).optional(),
  /** Regex on the label of the field right above it. */
  after: Regex.optional(),
  /** Shown only when another field of the form is yes (`true`) or no (`false`). */
  showIf: z.strictObject({ field: Regex, is: z.enum(['true', 'false']) }).optional(),
});

const Expect = z.strictObject({
  /** What the call ends in. */
  kind: z.enum(['applied', 'clarify', 'unsupported']),
  /** `unsupported`: a change that also carries the refusal as a note passes. */
  orNote: z.boolean().optional(),
  /** At most this many changes in the diff of the forms (unasked changes are a miss). */
  maxChanges: z.number().int().min(0).optional(),
  fields: z.array(FieldExpect).optional(),
  /** Changes that must be in the diff; `label` is a regex on the field label. */
  changes: z
    .array(z.strictObject({ kind: z.enum(['added', 'updated', 'removed', 'moved', 'form']), task: z.string(), label: Regex }))
    .optional(),
  /** Hand-written fields the call touched; the app must report each (regex on the label). */
  protected: z.array(Regex).optional(),
  /** Language of the summary, question or reason. */
  lang: z.enum(['en', 'id']).optional(),
});

const Reference = z.strictObject({ ops: z.array(z.unknown()).min(1), summary: z.string() });

const EditCase = z.strictObject({
  id: z.string().min(1),
  locale: z.enum(['en', 'id']),
  note: z.string().optional(),
  /** User Task names whose forms the call gets, in this order; default: every task with a form. */
  tasks: z.array(z.string()).optional(),
  /** The form open in the workspace (a task name). */
  focus: z.string().optional(),
  /** Labels of the fields picked in the workspace. */
  selection: z.array(z.string()).optional(),
  request: z.string().min(1),
  expect: Expect,
  reference: Reference,
});
export type FormEditCase = z.infer<typeof EditCase>;

const CreateCase = z.strictObject({
  id: z.string().min(1),
  locale: z.enum(['en', 'id']),
  request: z.string().min(1),
  /** The User Tasks that must get a form. */
  tasks: z.array(z.string()).min(1),
  /** Language the labels must be in (the UI language). */
  lang: z.enum(['en', 'id']),
});
export type CreateCaseT = z.infer<typeof CreateCase>;

const AnswerCase = z.strictObject({
  id: z.string().min(1),
  locale: z.enum(['en', 'id']),
  note: z.string().optional(),
  /** The form open in the workspace. */
  task: z.string().min(1),
  /** Labels picked in it. */
  fields: z.array(z.string()).min(1),
  prompt: z.string().min(1),
  /** Regexes the answer must match. */
  matches: z.array(Regex),
  /** One regex: the answer names the picked field as selected. */
  selected: Regex,
});
export type AnswerCaseT = z.infer<typeof AnswerCase>;

/** The `form` object of a routing case. */
export const RouteFormExpect = z.strictObject({
  /** The forms pre-check (and the open workspace) should open for this prompt and state. */
  gate: z.boolean(),
  action: z.enum(['create', 'change']).optional(),
  all: z.boolean().optional(),
  tasks: z.array(z.string()).optional(),
  /** Task whose form is open in the form workspace. */
  workspace: z.string().optional(),
  /** Labels picked in that form. */
  fields: z.array(z.string()).optional(),
  /** A User Task selected on the canvas. */
  selectedTask: z.string().optional(),
  /** Tasks that already have a form. */
  hasForm: z.array(z.string()).optional(),
});
export type RouteFormExpect = z.infer<typeof RouteFormExpect>;

const RouteExtra = z.strictObject({
  id: z.string().min(1),
  prompt: z.string().min(1),
  kind: z.enum(['bpmn', 'dmn', 'both', 'talk', 'form']),
  note: z.string().optional(),
  form: RouteFormExpect,
});

const Dataset = z.strictObject({
  description: z.string().optional(),
  forms: z.strictObject({
    en: z.record(z.string(), z.array(FieldDef)),
    id: z.record(z.string(), z.array(FieldDef)),
  }),
  cases: z.array(EditCase).min(1),
  route: z.array(RouteExtra),
  create: z.array(CreateCase),
  answer: z.array(AnswerCase),
});

export interface FormEditData {
  forms: Record<Locale, Record<string, z.infer<typeof FieldDef>[]>>;
  cases: FormEditCase[];
  route: (Omit<FormRoutingCase, 'gate'> & { form: RouteFormExpect })[];
  create: CreateCaseT[];
  answer: AnswerCaseT[];
}

const userTasks = (graph: RichGraph) => graph.elements.filter((element) => element.type === 'bpmn:UserTask');

/** The id of the User Task with this name. Throws for an unknown name: a typo in the dataset. */
export function taskIdOf(graph: RichGraph, name: string): string {
  const task = userTasks(graph).find((element) => element.name === name);
  if (!task) throw new Error(`no User Task named "${name}"`);
  return task.id;
}

/** The stored forms of a locale's base, by task id: the dataset's fields with ids and keys made by code. */
export function buildForms(data: FormEditData, locale: Locale, graph: RichGraph): Record<string, FormSpec> {
  const forms: Record<string, FormSpec> = {};
  for (const [task, fields] of Object.entries(data.forms[locale])) {
    const taskId = taskIdOf(graph, task);
    const taken = new Set<string>();
    forms[taskId] = createFormSpec(taskId, {
      fields: fields.map((field, index): Field => {
        const key = uniqueKey(keyFromLabel(field.label), taken);
        taken.add(key);
        return {
          id: `fld${index + 1}`,
          key,
          kind: field.kind,
          label: field.label,
          origin: field.user ? 'user' : 'ai',
          ...(field.required ? { required: true } : {}),
          ...(field.options ? { options: field.options.map((label, i) => ({ value: `opt${i + 1}`, label })) } : {}),
        };
      }),
    });
  }
  return forms;
}

export interface Prepared {
  targets: EditTarget[];
  selection: string[];
  focusTaskId?: string;
}

/** The call's input for a case, resolved against the base: targets in order, picked field ids, the open form. */
export function prepare(c: FormEditCase, graph: RichGraph, forms: Record<string, FormSpec>): Prepared {
  const names = c.tasks ?? Object.keys(forms).map((taskId) => userTasks(graph).find((e) => e.id === taskId)?.name ?? '');
  const lanes = new Map((graph.lanes ?? []).map((lane) => [lane.id, lane.name]));
  const targets = names.map((name): EditTarget => {
    const taskId = taskIdOf(graph, name);
    const element = userTasks(graph).find((e) => e.id === taskId);
    const lane = element?.laneId ? lanes.get(element.laneId) : undefined;
    return { taskId, task: name, ...(lane ? { lane } : {}), ...(forms[taskId] ? { form: forms[taskId] } : {}) };
  });
  const selection = (c.selection ?? []).map((label) => {
    const hit = targets.flatMap((target) => target.form?.fields ?? []).find((field) => field.label === label);
    if (!hit) throw new Error(`case ${c.id}: no field labelled "${label}" in the targets`);
    return hit.id;
  });
  return { targets, selection, ...(c.focus ? { focusTaskId: taskIdOf(graph, c.focus) } : {}) };
}

/** Fails at load on a malformed dataset: unknown task or field, a regex that does not compile, a duplicate id, an invalid base form. */
export function validateFormEditData(json: unknown, graphs: Record<Locale, RichGraph>): FormEditData {
  const data = Dataset.parse(json) as FormEditData;
  const ids = new Set<string>();
  for (const locale of ['en', 'id'] as const) {
    const forms = buildForms(data, locale, graphs[locale]);
    for (const form of Object.values(forms)) {
      const parsed = FormSpecSchema.safeParse(form);
      if (!parsed.success) throw new Error(`base form ${form.taskId}: ${parsed.error.issues[0]?.message}`);
    }
  }
  const regexes = (c: FormEditCase) => [
    ...(c.expect.fields ?? []).flatMap((f) => [f.label, f.notLabel, f.after, f.showIf?.field]),
    ...(c.expect.changes ?? []).map((x) => x.label),
    ...(c.expect.protected ?? []),
  ];
  for (const c of data.cases) {
    if (ids.has(c.id)) throw new Error(`duplicate id ${c.id}`);
    ids.add(c.id);
    const graph = graphs[c.locale];
    prepare(c, graph, buildForms(data, c.locale, graph));
    for (const pattern of regexes(c)) if (pattern) new RegExp(pattern, 'i');
    for (const f of c.expect.fields ?? []) taskIdOf(graph, f.task);
  }
  for (const c of data.create) {
    if (ids.has(c.id)) throw new Error(`duplicate id ${c.id}`);
    ids.add(c.id);
    for (const task of c.tasks) taskIdOf(graphs[c.locale], task);
  }
  for (const c of data.answer) {
    if (ids.has(c.id)) throw new Error(`duplicate id ${c.id}`);
    ids.add(c.id);
    const graph = graphs[c.locale];
    const forms = buildForms(data, c.locale, graph);
    const form = forms[taskIdOf(graph, c.task)];
    for (const label of c.fields) if (!form?.fields.some((field) => field.label === label)) throw new Error(`case ${c.id}: no field "${label}"`);
    for (const pattern of [...c.matches, c.selected]) new RegExp(pattern, 'i');
  }
  return data;
}

// ---- form change cases -------------------------------------------------------

const ID_WORDS = ['yang', 'dan', 'untuk', 'dengan', 'dari', 'atau', 'jika', 'ditambahkan', 'dihapus', 'diubah', 'dipindahkan', 'sekarang', 'wajib', 'diisi', 'setelah', 'sebelum', 'kolom', 'field', 'mana', 'saya', 'ingin', 'dimaksud', 'tampil', 'hanya', 'tidak'];
const EN_WORDS = ['the', 'and', 'for', 'with', 'from', 'or', 'if', 'of', 'added', 'removed', 'changed', 'moved', 'now', 'is', 'after', 'before', 'required', 'which', 'would', 'you', 'to', 'a'];

/** Crude: count common Indonesian and English function words. Unknown when the text has too few of either. */
export function textLang(text: string): 'id' | 'en' | 'unknown' {
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  const count = (set: string[]) => words.filter((word) => set.includes(word)).length;
  const id = count(ID_WORDS);
  const en = count(EN_WORDS);
  if (id === en) return 'unknown';
  return id > en ? 'id' : 'en';
}

const OP_NAMES = /\b(addField|updateField|changeKind|removeField|moveField|setCondition|updateForm)\b/;
const ALIAS = /\b[ft]\d+\b/;
const TAG = /\[(FORM|SELECTION|HISTORY|PROBLEMS|REQ)\]/;
const CAMEL = /\b[a-z]+[A-Z][A-Za-z]+\b/;

/** What a person must never read in a reply: an alias, an op name, a section tag, a variable name. */
export function leaksOf(text: string): string[] {
  const hits: string[] = [];
  const alias = text.match(ALIAS)?.[0];
  if (alias) hits.push(`id ${alias}`);
  const op = text.match(OP_NAMES)?.[0];
  if (op) hits.push(`op ${op}`);
  const tag = text.match(TAG)?.[0];
  if (tag) hits.push(`tag ${tag}`);
  const camel = text.match(CAMEL)?.[0];
  if (camel) hits.push(`variable ${camel}`);
  return hits;
}

/** What one change call did, as the live suite reads it. */
export interface EditView {
  kind: 'applied' | 'clarify' | 'unsupported' | 'error';
  /** The summary (applied), the question (clarify) or the reason (unsupported), then the summary. */
  text: string;
  /** Every target form after the change, by task name. */
  after: Record<string, FormSpec | undefined>;
  changes: (FormChange & { task: string })[];
  touchedProtected: (ProtectedField & { task: string })[];
  /** The part of the request the ops could not do. */
  unsupportedNote?: string;
  /** The first reply was unusable and a plain-text retry ran. */
  schemaRetry: boolean;
  /** A correction turn ran: the ops did not apply. */
  correction: boolean;
  calls: number;
  ms: number;
  error?: string;
}

export interface EditRow {
  id: string;
  kind: EditView['kind'];
  pass: boolean;
  problems: string[];
  /** No retry and no correction: the first reply parsed and applied. */
  firstValid: boolean;
  corrected: boolean;
  leaks: string[];
  calls: number;
  ms: number;
}

const re = (pattern: string) => new RegExp(pattern, 'i');

function checkField(want: z.infer<typeof FieldExpect>, view: EditView, problems: string[]) {
  const form = view.after[want.task];
  const index = form?.fields.findIndex((field) => re(want.label).test(field.label)) ?? -1;
  const field = form && index >= 0 ? form.fields[index] : undefined;
  if (!form || !field) return void problems.push(`no field /${want.label}/ in ${want.task}`);
  if (want.notLabel && re(want.notLabel).test(field.label)) problems.push(`label "${field.label}" is in the wrong language`);
  if (want.required !== undefined && Boolean(field.required) !== want.required) problems.push(`"${field.label}" required ${Boolean(field.required)}, wanted ${want.required}`);
  if (want.fieldKind && field.kind !== want.fieldKind) problems.push(`"${field.label}" is ${field.kind}, wanted ${want.fieldKind}`);
  if (want.email && !(field.format === 'email' || field.rules?.preset === 'email')) problems.push(`"${field.label}" has no email format`);
  if (want.options) {
    const have = new Set((field.options ?? []).map((option) => option.label.trim().toLowerCase()));
    const wanted = new Set(want.options.map((label) => label.trim().toLowerCase()));
    const same = have.size === wanted.size && [...wanted].every((label) => have.has(label));
    if (!same) problems.push(`options [${(field.options ?? []).map((o) => o.label).join(', ')}], wanted [${want.options.join(', ')}]`);
  }
  if (want.after) {
    const above = index > 0 ? form.fields[index - 1]!.label : '';
    if (!re(want.after).test(above)) problems.push(`"${field.label}" sits below "${above || 'the top'}", wanted below /${want.after}/`);
  }
  if (want.showIf) {
    const cond = field.showIf;
    const ref = cond ? form.fields.find((entry) => entry.key === cond.field) : undefined;
    const no = cond && ((cond.op === 'eq' && (cond.value === false || /^(no|false|tidak)$/i.test(String(cond.value)))) || (cond.op === 'neq' && cond.value === true));
    const yes = cond && ((cond.op === 'eq' && (cond.value === true || /^(yes|true|ya)$/i.test(String(cond.value)))) || (cond.op === 'neq' && cond.value === false));
    if (!cond) problems.push(`"${field.label}" has no condition`);
    else if (!ref || !re(want.showIf.field).test(ref.label)) problems.push(`the condition reads "${ref?.label ?? cond.field}", wanted /${want.showIf.field}/`);
    else if (want.showIf.is === 'false' ? !no : !yes) problems.push(`the condition is ${cond.op} ${String(cond.value)}, wanted "${want.showIf.is}"`);
  }
}

/** Scores one case against what the call did. */
export function scoreEdit(c: FormEditCase, view: EditView): EditRow {
  const base = { id: c.id, kind: view.kind, calls: view.calls, ms: view.ms, corrected: view.correction };
  if (view.kind === 'error') {
    return { ...base, pass: false, problems: [view.error ?? 'failed'], firstValid: false, leaks: [] };
  }
  const problems: string[] = [];
  const want = c.expect;
  const leaks = leaksOf(`${view.text} ${view.unsupportedNote ?? ''}`);
  if (leaks.length > 0) problems.push(`the reply shows ${leaks.join(', ')}`);

  const noted = want.kind === 'unsupported' && want.orNote && view.kind === 'applied' && Boolean(view.unsupportedNote);
  if (view.kind !== want.kind && !noted) problems.push(`wanted ${want.kind}, got ${view.kind}`);
  if (want.maxChanges !== undefined && view.changes.length > want.maxChanges) {
    problems.push(`${view.changes.length} changes (${view.changes.map((x) => `${x.kind} ${x.label ?? 'form'}`).join('; ')}), wanted at most ${want.maxChanges}`);
  }
  if (view.kind === 'applied') {
    for (const field of want.fields ?? []) checkField(field, view, problems);
    for (const wanted of want.changes ?? []) {
      if (!view.changes.some((x) => x.kind === wanted.kind && x.task === wanted.task && re(wanted.label).test(x.label ?? ''))) {
        problems.push(`no ${wanted.kind} change for /${wanted.label}/ in ${wanted.task}`);
      }
    }
    for (const pattern of want.protected ?? []) {
      if (!view.touchedProtected.some((x) => re(pattern).test(x.label))) problems.push(`the touched hand-written field /${pattern}/ was not reported`);
    }
  }
  if (want.lang && view.text) {
    const spoken = textLang(view.text);
    if (spoken !== want.lang && spoken !== 'unknown') problems.push(`reply reads ${spoken}, wanted ${want.lang}`);
  }
  return { ...base, pass: problems.length === 0, problems, firstValid: !view.schemaRetry && !view.correction, leaks };
}

export function editSummary(rows: EditRow[]) {
  const count = (test: (row: EditRow) => boolean) => rows.filter(test).length;
  return {
    cases: rows.length,
    pass: count((r) => r.pass),
    firstValid: count((r) => r.firstValid),
    corrected: count((r) => r.corrected),
    leaks: count((r) => r.leaks.length > 0),
    callsPerCase: rows.reduce((sum, r) => sum + r.calls, 0) / (rows.length || 1),
    msMedian: [...rows.map((r) => r.ms)].sort((a, b) => a - b)[Math.floor(rows.length / 2)] ?? 0,
  };
}

export function renderEdit(head: RunHead & { promptHash?: string }, rows: EditRow[], health?: RunHealth): string {
  const s = editSummary(rows);
  const pct = (k: number) => `${k}/${s.cases} (${Math.round((100 * k) / (s.cases || 1))}%)`;
  return [
    `# Form change eval: ${head.provider} ${head.model}, ${head.date}${head.tag ? `, ${head.tag}` : ''}${head.promptHash ? `, prompt ${head.promptHash}` : ''}`,
    '',
    ...renderHealth(health),
    '| case | outcome | pass | first reply valid | corrected | calls | ms | problems |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map((r) => `| ${r.id} | ${r.kind} | ${r.pass ? 'yes' : 'NO'} | ${r.firstValid ? 'yes' : 'no'} | ${r.corrected ? 'yes' : 'no'} | ${r.calls} | ${r.ms} | ${r.problems.join('; ')} |`),
    '',
    `- cases passing: ${pct(s.pass)}`,
    `- first reply valid (no schema retry, no correction): ${pct(s.firstValid)}`,
    `- correction turn used: ${pct(s.corrected)}; replies that show an id, op, tag or variable name: ${pct(s.leaks)}`,
    `- calls per case: ${s.callsPerCase.toFixed(2)}; median latency ${s.msMedian} ms`,
    '',
  ].join('\n');
}

// ---- router ------------------------------------------------------------------


export interface FormRoutingCase {
  id: string;
  prompt: string;
  gate: boolean;
  kind: 'bpmn' | 'dmn' | 'both' | 'talk' | 'form';
  workspace?: boolean;
  form?: RouteFormExpect;
}

/** Parses the `form` objects of the routing file and checks every name they use exists in the base of the case's locale. */
export function validateFormRouting(cases: FormRoutingCase[], graphs: Record<Locale, RichGraph>, data: FormEditData): FormRoutingCase[] {
  const extra: FormRoutingCase[] = data.route.map((c) => ({ ...c, gate: false }));
  const formCases = [...cases.filter((c) => c.form !== undefined), ...extra];
  const ids = new Set<string>();
  for (const c of formCases) {
    if (ids.has(c.id)) throw new Error(`duplicate routing id ${c.id}`);
    ids.add(c.id);
    const form = RouteFormExpect.parse(c.form);
    const locale: Locale = c.id.startsWith('id-') ? 'id' : 'en';
    const graph = graphs[locale];
    for (const name of [form.workspace, form.selectedTask, ...(form.tasks ?? []), ...(form.hasForm ?? [])]) if (name) taskIdOf(graph, name);
    if (form.fields && !form.workspace) throw new Error(`${c.id}: picked fields need an open workspace`);
    if (form.workspace) {
      const fields = data.forms[locale][form.workspace];
      for (const label of form.fields ?? []) if (!fields?.some((field) => field.label === label)) throw new Error(`${c.id}: no field "${label}" in ${form.workspace}`);
    }
    if (c.kind === 'form' && !form.action) throw new Error(`${c.id}: a form verdict needs an action`);
  }
  return formCases;
}

export type RouteGot = FormRoutingCase['kind'];

export interface FormRouteRow {
  id: string;
  expected: RouteGot;
  /** `talk`, or the kind of a modify reply. */
  got: RouteGot | null;
  /** The form verdict read the action and the tasks as expected (only for a form verdict on a form case). */
  detail: boolean | null;
  /** A regression prompt (an earlier DMN or diagram case) rather than a new form prompt. */
  regression: boolean;
  pass: boolean | null;
}

export function formRoutingSummary(rows: FormRouteRow[]) {
  const ratio = (k: number, n: number) => (n === 0 ? null : k / n);
  const called = rows.filter((r) => r.got !== null);
  const wantsForm = called.filter((r) => r.expected === 'form');
  const saidForm = called.filter((r) => r.got === 'form');
  const forms = called.filter((r) => !r.regression);
  const plain = called.filter((r) => r.expected === 'bpmn');
  return {
    calls: called.length,
    kind: { pass: forms.filter((r) => r.got === r.expected).length, of: forms.length },
    form: {
      precision: ratio(saidForm.filter((r) => r.expected === 'form').length, saidForm.length),
      recall: ratio(wantsForm.filter((r) => r.got === 'form').length, wantsForm.length),
      tp: saidForm.filter((r) => r.expected === 'form').length,
      fp: saidForm.filter((r) => r.expected !== 'form').length,
      fn: wantsForm.filter((r) => r.got !== 'form').length,
    },
    plainSentToForm: plain.filter((r) => r.got === 'form').length,
    plainCalls: plain.length,
    detail: { pass: wantsForm.filter((r) => r.detail === true).length, of: wantsForm.filter((r) => r.got === 'form').length },
    regression: { pass: called.filter((r) => r.regression && r.got === r.expected).length, of: called.filter((r) => r.regression).length },
  };
}

export function renderFormRouting(head: RunHead, rows: FormRouteRow[]): string {
  const s = formRoutingSummary(rows);
  const f = (v: number | null) => (v === null ? 'n/a' : `${(100 * v).toFixed(0)}%`);
  return [
    `# Form routing eval: ${head.provider} ${head.model}, ${head.date}${head.tag ? `, ${head.tag}` : ''}`,
    '',
    '| prompt | set | expected | router said | action and tasks ok | ok |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows.map((r) => `| ${r.id} | ${r.regression ? 'regression' : 'form'} | ${r.expected} | ${r.got ?? '-'} | ${r.detail === null ? '-' : r.detail ? 'yes' : 'NO'} | ${r.pass === null ? '-' : r.pass ? 'yes' : 'NO'} |`),
    '',
    `- router calls: ${s.calls}; kind correct on the new form prompts: ${s.kind.pass}/${s.kind.of}`,
    `- form verdict: precision ${f(s.form.precision)} (${s.form.tp} right, ${s.form.fp} wrong), recall ${f(s.form.recall)} (${s.form.fn} missed)`,
    `- action, all and tasks read as expected on right form verdicts: ${s.detail.pass}/${s.detail.of}`,
    `- plain diagram prompts answered with a form verdict: ${s.plainSentToForm} of ${s.plainCalls}`,
    `- regression prompts (DMN and diagram, nearest to forms) unchanged: ${s.regression.pass}/${s.regression.of}`,
    '',
  ].join('\n');
}

// ---- create from the chat and the answer --------------------------------------

const ID_LABEL = ['nama', 'tanggal', 'alasan', 'jenis', 'jumlah', 'catatan', 'keterangan', 'nomor', 'alamat', 'mulai', 'selesai', 'cuti', 'setuju', 'disetujui', 'keputusan', 'komentar', 'lampiran', 'karyawan', 'atasan', 'pengajuan', 'hari', 'durasi', 'telepon', 'penolakan', 'persetujuan', 'saldo', 'sisa', 'pengganti', 'kontak', 'darurat'];
const EN_LABEL = ['name', 'date', 'reason', 'type', 'amount', 'note', 'notes', 'comment', 'comments', 'number', 'address', 'start', 'end', 'leave', 'approve', 'approved', 'decision', 'employee', 'manager', 'request', 'days', 'duration', 'phone', 'rejection', 'approval', 'balance', 'remaining', 'replacement', 'contact', 'emergency'];

/** The language of a set of labels: the words of each, counted against two short lists. */
export function labelsLang(labels: string[]): 'id' | 'en' | 'unknown' {
  const words = labels.join(' ').toLowerCase().match(/[a-z]+/g) ?? [];
  const id = words.filter((word) => ID_LABEL.includes(word)).length;
  const en = words.filter((word) => EN_LABEL.includes(word)).length;
  if (id === en) return 'unknown';
  return id > en ? 'id' : 'en';
}

export interface CreateView {
  /** The outcome kind of the app's own request path. */
  routed: string;
  /** The User Task names the outcome targets. */
  targets: string[];
  /** The labels of every field of the draft, by task name. */
  drafts: Record<string, string[]>;
  failed: number;
  calls: number;
  ms: number;
  error?: string;
}

export interface CreateRow {
  id: string;
  pass: boolean;
  problems: string[];
  calls: number;
  ms: number;
}

export function scoreCreate(c: CreateCaseT, view: CreateView): CreateRow {
  const base = { id: c.id, calls: view.calls, ms: view.ms };
  if (view.error) return { ...base, pass: false, problems: [view.error] };
  const problems: string[] = [];
  if (view.routed !== 'forms-generate') problems.push(`the request ended in ${view.routed}, wanted forms-generate`);
  const missing = c.tasks.filter((task) => !view.targets.includes(task));
  const extra = view.targets.filter((task) => !c.tasks.includes(task));
  if (missing.length > 0) problems.push(`no target for ${missing.join(', ')}`);
  if (extra.length > 0) problems.push(`unexpected targets ${extra.join(', ')}`);
  for (const task of c.tasks) {
    const labels = view.drafts[task] ?? [];
    if (labels.length === 0) problems.push(`no draft for ${task}`);
    else {
      const spoken = labelsLang(labels);
      if (spoken !== c.lang && spoken !== 'unknown') problems.push(`labels of ${task} read ${spoken}, wanted ${c.lang}`);
    }
  }
  if (view.failed > 0) problems.push(`${view.failed} tasks failed`);
  return { ...base, pass: problems.length === 0, problems };
}

export interface AnswerRow {
  id: string;
  pass: boolean;
  problems: string[];
  calls: number;
  ms: number;
}

export function scoreAnswer(c: AnswerCaseT, outcome: { kind: string; text?: string }, calls: number, ms: number, error?: string): AnswerRow {
  const base = { id: c.id, calls, ms };
  if (error) return { ...base, pass: false, problems: [error] };
  if (outcome.kind !== 'answer') return { ...base, pass: false, problems: [`outcome ${outcome.kind}, wanted an answer`] };
  const text = outcome.text ?? '';
  const problems = [
    ...c.matches.filter((pattern) => !re(pattern).test(text)).map((pattern) => `the answer misses /${pattern}/`),
    ...(re(c.selected).test(text) ? [] : ['the answer does not name the picked field as selected']),
    ...leaksOf(text).map((hit) => `the answer shows ${hit}`),
  ];
  return { ...base, pass: problems.length === 0, problems };
}

export function renderRest(head: RunHead, creates: CreateRow[], answers: AnswerRow[]): string {
  const row = (r: CreateRow | AnswerRow) => `| ${r.id} | ${r.pass ? 'yes' : 'NO'} | ${r.calls} | ${r.ms} | ${r.problems.join('; ')} |`;
  return [
    `# Forms in the chat, create and answer: ${head.provider} ${head.model}, ${head.date}${head.tag ? `, ${head.tag}` : ''}`,
    '',
    '| case | pass | calls | ms | problems |',
    '| --- | --- | --- | --- | --- |',
    ...creates.map(row),
    ...answers.map(row),
    '',
    `- create: ${creates.filter((r) => r.pass).length}/${creates.length} passing, ${creates.reduce((n, r) => n + r.calls, 0)} calls (router plus generator)`,
    `- answer: ${answers.filter((r) => r.pass).length}/${answers.length} passing`,
    '',
  ].join('\n');
}
