import { z } from 'zod';
import { getTemplate } from '../src/features/chat/templates';
import { normalizeRichGraph } from '../src/lib/richGraphNormalize';
import { RichGraph } from '../src/lib/richGraphSchema';
import { extractJson } from '../src/lib/richGraphParse';
import { buildFormContext, type FormContext } from '../src/lib/forms/formContext';
import {
  AiFormsResultSchema,
  isInputKind,
  type AiVariable,
  type Field,
  type FormSpec,
} from '../src/lib/forms/formSpec';
import type { FormIssue } from '../src/lib/forms/formValidate';
import type { UsageTotals } from '../src/lib/usage';
import type { Locale } from './precision';

// Pure scoring for the live forms eval. No provider, no I/O: src/lib/evalForms.test.ts runs
// without a key. Metrics are rule based (no LLM judge): see eval/README.md.

// ---- dataset ---------------------------------------------------------------

/** A concept is a list of synonyms; it is met when any of them is part of a field's key or label. */
const Concepts = z.array(z.array(z.string().min(1)).min(1));

const TaskExpect = z.strictObject({
  /** Fields the form must have, as concepts. */
  concepts: Concepts.optional(),
  /** `display` fields the form must have, as concepts. */
  display: Concepts.optional(),
  /** Gateway tasks need a decision field unless this is false; true asks for one anyway. */
  decision: z.boolean().optional(),
});

const Case = z.strictObject({
  id: z.string().min(1),
  locale: z.enum(['en', 'id']),
  /** Language of the labels sent to the model. Default: `locale`. */
  lang: z.string().min(2).optional(),
  note: z.string().optional(),
  // The process: exactly one of these four.
  template: z.string().optional(),
  base: z.boolean().optional(),
  graph: z.unknown().optional(),
  synthetic: z.strictObject({ tasks: z.number().int().min(2).max(60) }).optional(),
  /** Expectations by User Task id. */
  expect: z.record(z.string(), TaskExpect).optional(),
  /** Concepts that are one piece of data wherever they appear: they must share a key across the forms that use them. */
  shared: Concepts.optional(),
  /** Per gateway id: synonyms of the quantity it asks about, which a form at or before its task must collect. */
  gatewayVars: z.record(z.string(), z.array(z.string().min(1)).min(1)).optional(),
  /** Task ids that must not get a form. */
  noForm: z.array(z.string()).optional(),
  /** Exact number of forms, for cases where it is not "one per User Task". */
  formCount: z.number().int().min(0).optional(),
  /** Text that must not appear in any key, label, help or option (injection and leak checks). */
  forbid: z.array(z.string().min(1)).optional(),
});

export type FormsCase = z.infer<typeof Case>;
export type TaskExpect = z.infer<typeof TaskExpect>;

const GRANT_TASKS = [
  ['Submit the grant application', 'Applicant'],
  ['Check the application is complete', 'Officer'],
  ['Request missing documents', 'Officer'],
  ['Score the project plan', 'Reviewer'],
  ['Score the budget', 'Reviewer'],
  ['Hold the panel meeting', 'Officer'],
  ['Decide on the grant', 'Committee'],
  ['Prepare the grant agreement', 'Officer'],
  ['Sign the agreement', 'Applicant'],
  ['Countersign the agreement', 'Committee'],
  ['Register the beneficiary', 'Finance'],
  ['Pay the first instalment', 'Finance'],
  ['Submit the progress report', 'Applicant'],
  ['Review the progress report', 'Reviewer'],
  ['Pay the second instalment', 'Finance'],
  ['Submit the final report', 'Applicant'],
  ['Audit the final report', 'Reviewer'],
  ['Close the grant file', 'Officer'],
] as const;

/** A chain of User Tasks with one decision gateway, to push past one batch. */
export function syntheticGraph(taskCount: number): RichGraph {
  const tasks = Array.from({ length: taskCount }, (_, i) => {
    const [name, lane] = GRANT_TASKS[i % GRANT_TASKS.length];
    return {
      id: `t${i + 1}`,
      name: i < GRANT_TASKS.length ? name : `${name} (${Math.floor(i / GRANT_TASKS.length) + 1})`,
      lane,
    };
  });
  const lanes = [...new Set(tasks.map((t) => t.lane))];
  const gate = Math.min(6, taskCount - 1);
  const elements = [
    { id: 'start', type: 'bpmn:StartEvent', name: 'Call opens', laneId: 'lane_0' },
    ...tasks.map((t) => ({
      id: t.id,
      type: 'bpmn:UserTask',
      name: t.name,
      laneId: `lane_${lanes.indexOf(t.lane)}`,
    })),
    { id: 'g_decide', type: 'bpmn:ExclusiveGateway', name: 'Grant approved?', laneId: 'lane_0' },
    { id: 'end_no', type: 'bpmn:EndEvent', name: 'Rejected', laneId: 'lane_0' },
    { id: 'end_ok', type: 'bpmn:EndEvent', name: 'Closed', laneId: 'lane_0' },
  ];
  const flows = [{ id: 'f_start', from: 'start', to: 't1' }] as {
    id: string;
    from: string;
    to: string;
    label?: string;
    default?: boolean;
  }[];
  tasks.forEach((t, i) => {
    const next = i + 1 < taskCount ? `t${i + 2}` : 'end_ok';
    if (i + 1 === gate) {
      flows.push({ id: `f_${t.id}`, from: t.id, to: 'g_decide' });
      flows.push({ id: 'f_yes', from: 'g_decide', to: next, label: 'Yes' });
      flows.push({ id: 'f_no', from: 'g_decide', to: 'end_no', label: 'No', default: true });
    } else flows.push({ id: `f_${t.id}`, from: t.id, to: next });
  });
  return RichGraph.parse({
    version: 1,
    description:
      'A funding body runs a grant call: applicants apply, reviewers score, a committee decides, finance pays in instalments.',
    meta: {
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      originalPrompt: 'Grant call',
      editHistory: [],
    },
    process: { id: 'process_grant', name: 'Grant call', kind: 'collaboration' },
    pools: [{ id: 'pool_grant', name: 'Grant call' }],
    lanes: lanes.map((name, order) => ({ id: `lane_${order}`, name, order, poolId: 'pool_grant' })),
    elements,
    flows,
  });
}

/** The process a case runs on, normalized like the app does. */
export function caseGraph(c: FormsCase, bases: Record<Locale, RichGraph>): RichGraph {
  if (c.template) return getTemplate(c.template, c.locale);
  if (c.base) return bases[c.locale];
  if (c.synthetic) return syntheticGraph(c.synthetic.tasks);
  return normalizeRichGraph(RichGraph.parse(c.graph)).graph;
}

/** Parses the dataset and checks every id it names exists in the process. Throws on a mistake. */
export function validateFormsCases(data: unknown, bases: Record<Locale, RichGraph>): FormsCase[] {
  const cases = z.array(Case).min(1).parse(data);
  const ids = new Set<string>();
  for (const c of cases) {
    if (ids.has(c.id)) throw new Error(`duplicate case id ${c.id}`);
    ids.add(c.id);
    const sources = [c.template, c.base, c.graph, c.synthetic].filter(
      (s) => s !== undefined
    ).length;
    if (sources !== 1)
      throw new Error(`${c.id}: give exactly one of template, base, graph, synthetic`);
    const graph = caseGraph(c, bases);
    const ctx = buildFormContext(graph, { lang: c.lang ?? c.locale });
    const gateways = new Set(
      graph.elements.filter((e) => e.type.endsWith('Gateway')).map((e) => e.id)
    );
    for (const id of Object.keys(c.expect ?? {})) {
      if (!ctx.byId.has(id))
        throw new Error(`${c.id}: expect names "${id}", which is not a User Task of the process`);
    }
    for (const id of c.noForm ?? []) {
      if (!graph.elements.some((e) => e.id === id))
        throw new Error(`${c.id}: noForm names unknown element "${id}"`);
    }
    for (const id of Object.keys(c.gatewayVars ?? {})) {
      if (!gateways.has(id))
        throw new Error(`${c.id}: gatewayVars names "${id}", which is not a gateway`);
    }
  }
  return cases;
}

// ---- matching --------------------------------------------------------------

const compact = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

const haystack = (f: Pick<Field, 'key' | 'label'>) => compact(`${f.key} ${f.label}`);

/** A field meets a concept when any synonym (spaces and punctuation ignored) is part of its key or label. */
export const matchesConcept = (f: Pick<Field, 'key' | 'label'>, concept: readonly string[]) => {
  const hay = haystack(f);
  return concept.some((word) => {
    const w = compact(word);
    return w.length > 0 && hay.includes(w);
  });
};

// Indonesian words that show a key was not written in English. Four letters or more, no English twin.
const ID_WORDS = new Set([
  'tanggal',
  'mulai',
  'selesai',
  'nama',
  'jumlah',
  'setuju',
  'disetujui',
  'catatan',
  'alasan',
  'jenis',
  'keputusan',
  'pengajuan',
  'karyawan',
  'atasan',
  'cuti',
  'tagihan',
  'pemasok',
  'pembayaran',
  'bayar',
  'keluhan',
  'pelanggan',
  'nomor',
  'alamat',
  'kontrak',
  'durasi',
  'hari',
  'tidak',
  'ditolak',
  'persetujuan',
  'pesanan',
  'barang',
  'anggaran',
  'tinjau',
  'deskripsi',
  'keterangan',
  'jabatan',
  'perangkat',
  'masalah',
  'penyelesaian',
  'tindakan',
  'penyebab',
  'harga',
  'biaya',
  'faktur',
  'prioritas',
  'kategori',
  'rencana',
  'akun',
  'tujuan',
  'lampiran',
  'sudah',
]);

const keyWords = (key: string) =>
  key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

/** True when a key is plain English camelCase as far as a word list can tell. */
export const keyIsEnglish = (key: string) => !keyWords(key).some((w) => ID_WORDS.has(w));

// ---- scoring ---------------------------------------------------------------

/** One `collectStream` call, as the live harness logged it. `json` marks a first attempt (a retry is plain text). */
export interface CollectCall {
  json: boolean;
  text: string;
  finishReason?: string;
  ms: number;
}

export interface RunData {
  ctx: FormContext;
  /** Merged forms of the proposal, any order. */
  forms: readonly FormSpec[];
  variables: readonly AiVariable[];
  issues: readonly FormIssue[];
  diagnostics: readonly { level: string; message: string }[];
  /** Tasks the proposal reported as failed. */
  failed: number;
  calls: readonly CollectCall[];
  usages: readonly UsageTotals[];
  ms: number;
  /** A transport or model failure that stopped the run. */
  error?: string;
}

export type Ratio = { met: number; total: number };

export interface CaseScore {
  id: string;
  locale: Locale;
  error?: string;
  tasks: number;
  formed: number;
  fields: number;
  /** First attempts (one per batch), how many passed strict parse + zod as they came, and retries made. */
  firstCalls: number;
  strictFirst: number;
  /** First attempts that needed no retry (the app repaired what it could). */
  usableFirst: number;
  /** Causes of the first attempts that failed the strict check, one entry per cause per call. */
  strictCauses: string[];
  retries: number;
  /** Every User Task got a form and none failed. */
  complete: boolean;
  coverage: Ratio;
  concepts: Ratio;
  display: Ratio;
  decision: Ratio;
  gatewayVars: Ratio;
  /** Display fields whose key an earlier form collects. */
  displayValid: Ratio;
  /** Concepts used by two or more forms that share one key. */
  keyConsistency: Ratio;
  typeConflicts: number;
  keyLang: Ratio;
  /** Fields the normalizer dropped, and every repair it logged at warn level. */
  dropped: number;
  repairs: number;
  /** Count of expectations that failed on `noForm`, `formCount`, `forbid`. */
  edgeFailures: string[];
  tokens: { input: number; cached: number; output: number };
  fromCache: number;
}

const ratio = (met: number, total: number): Ratio => ({ met, total });

const valueAt = (root: unknown, path: readonly PropertyKey[]): unknown =>
  path.reduce<unknown>(
    (node, key) => (node as Record<PropertyKey, unknown> | undefined)?.[key],
    root
  );

/**
 * Why a raw reply fails the strict check: JSON, then the strict schema, nothing repaired.
 * Empty when it passes. Schema causes are `path: code detail`, with list indexes as `[]`.
 */
export function strictProblems(call: Pick<CollectCall, 'text' | 'finishReason'>): string[] {
  if (call.finishReason === 'length') return ['truncated'];
  let raw: unknown;
  try {
    raw = JSON.parse(extractJson(call.text));
  } catch {
    return ['not JSON'];
  }
  const parsed = AiFormsResultSchema.safeParse(raw);
  if (parsed.success) return [];
  const causes = parsed.error.issues.map((issue) => {
    const where = issue.path.map((p) => (typeof p === 'number' ? '[]' : String(p))).join('.');
    let detail = issue.message;
    if ('keys' in issue && Array.isArray(issue.keys)) detail = issue.keys.join(',');
    // The value the model wrote, for a value outside an enum.
    else if (issue.code === 'invalid_value')
      detail = `got ${JSON.stringify(valueAt(raw, issue.path))}`;
    return `${where}: ${issue.code} ${detail}`.slice(0, 120);
  });
  return [...new Set(causes)];
}

export const isStrictValid = (call: Pick<CollectCall, 'text' | 'finishReason'>): boolean =>
  strictProblems(call).length === 0;

const DECISION_KINDS = new Set(['boolean', 'select', 'radio']);
const isDecision = (f: Field) => DECISION_KINDS.has(f.kind) && !f.readOnly;
const DROPPED = /^Form (field|variable)? ?dropped$/;

export function scoreCase(c: FormsCase, run: RunData): CaseScore {
  const { ctx } = run;
  const byTask = new Map(run.forms.map((f) => [f.taskId, f]));
  const formed = ctx.taskIds.filter((id) => byTask.has(id));
  const fieldsOf = (id: string): readonly Field[] => byTask.get(id)?.fields ?? [];
  const all = run.forms.flatMap((f) => f.fields);

  // Expected concepts, display fields and decision fields.
  let conceptsMet = 0;
  let conceptsTotal = 0;
  let displayMet = 0;
  let displayTotal = 0;
  for (const [id, want] of Object.entries(c.expect ?? {})) {
    const fields = fieldsOf(id);
    for (const concept of want.concepts ?? []) {
      conceptsTotal++;
      if (fields.some((f) => matchesConcept(f, concept))) conceptsMet++;
    }
    for (const concept of want.display ?? []) {
      displayTotal++;
      if (fields.some((f) => f.kind === 'display' && matchesConcept(f, concept))) displayMet++;
    }
  }

  const decisionTasks = ctx.taskIds.filter((id) => {
    const flag = c.expect?.[id]?.decision;
    return flag ?? ctx.gatewayTasks.has(id);
  });
  const decisionMet = decisionTasks.filter((id) => fieldsOf(id).some(isDecision)).length;

  // A gateway on a quantity needs it as an input in the task before the gateway or any task above it.
  let gwMet = 0;
  let gwTotal = 0;
  for (const [gatewayId, words] of Object.entries(c.gatewayVars ?? {})) {
    gwTotal++;
    const task = ctx.tasks.find((t) => t.gateways.some((g) => g.id === gatewayId));
    if (!task) continue;
    const ids = [task.id, ...(ctx.ancestors[task.id] ?? [])];
    if (ids.some((id) => fieldsOf(id).some((f) => isInputKind(f.kind) && matchesConcept(f, words))))
      gwMet++;
  }

  // Display fields must read a key an earlier task collects (a chain of displays counts).
  let displayOk = 0;
  let displayAll = 0;
  for (const form of run.forms) {
    for (const f of form.fields) {
      if (f.kind !== 'display') continue;
      displayAll++;
      const earlier = (ctx.ancestors[form.taskId] ?? []).flatMap(fieldsOf);
      if (earlier.some((x) => x.key === f.key)) displayOk++;
    }
  }

  // Same concept in two or more forms: some key is shared by all of them.
  let consistent = 0;
  let shared = 0;
  for (const concept of c.shared ?? []) {
    const sets = run.forms
      .map((f) => new Set(f.fields.filter((x) => matchesConcept(x, concept)).map((x) => x.key)))
      .filter((s) => s.size > 0);
    if (sets.length < 2) continue;
    shared++;
    if ([...sets[0]].some((k) => sets.every((s) => s.has(k)))) consistent++;
  }

  const keys = [...all.map((f) => f.key), ...run.variables.map((v) => v.key)];

  const edgeFailures: string[] = [];
  for (const id of c.noForm ?? []) if (byTask.has(id)) edgeFailures.push(`form for ${id}`);
  if (c.formCount !== undefined && run.forms.length !== c.formCount)
    edgeFailures.push(`formCount ${run.forms.length}, want ${c.formCount}`);
  if (c.forbid?.length) {
    const texts = [
      ...all.flatMap((f) => [
        f.key,
        f.label,
        f.help ?? '',
        ...(f.options ?? []).flatMap((o) => [o.value, o.label]),
      ]),
      ...run.variables.flatMap((v) => [v.key, v.label]),
    ].map((t) => t.toLowerCase());
    for (const word of c.forbid)
      if (texts.some((t) => t.includes(word.toLowerCase())))
        edgeFailures.push(`forbidden text "${word}"`);
  }

  const firstCalls = run.calls.filter((call) => call.json);
  const input = run.usages.reduce((n, u) => n + u.input, 0);
  const cached = run.usages.reduce((n, u) => n + (u.cachedInput ?? 0), 0);
  return {
    id: c.id,
    locale: c.locale,
    error: run.error,
    tasks: ctx.taskIds.length,
    formed: formed.length,
    fields: all.length,
    firstCalls: firstCalls.length,
    strictFirst: firstCalls.filter(isStrictValid).length,
    usableFirst: Math.max(0, firstCalls.length - (run.calls.length - firstCalls.length)),
    strictCauses: firstCalls.flatMap(strictProblems),
    retries: run.calls.length - firstCalls.length,
    complete: !run.error && run.failed === 0 && formed.length === ctx.taskIds.length,
    coverage: ratio(formed.length, ctx.taskIds.length),
    concepts: ratio(conceptsMet, conceptsTotal),
    display: ratio(displayMet, displayTotal),
    decision: ratio(decisionMet, decisionTasks.length),
    gatewayVars: ratio(gwMet, gwTotal),
    displayValid: ratio(displayOk, displayAll),
    keyConsistency: ratio(consistent, shared),
    typeConflicts: run.issues.filter((i) => i.code === 'keyTypeConflict').length,
    keyLang: ratio(keys.filter(keyIsEnglish).length, keys.length),
    dropped: run.diagnostics.filter((d) => DROPPED.test(d.message)).length,
    repairs: run.diagnostics.filter((d) => d.level === 'warn').length,
    edgeFailures,
    tokens: { input, cached, output: run.usages.reduce((n, u) => n + u.output, 0) },
    fromCache: input ? cached / input : 0,
  };
}

// ---- report ----------------------------------------------------------------

const sum = (values: number[]) => values.reduce((n, v) => n + v, 0);
const pct = (r: Ratio) => (r.total ? `${Math.round((100 * r.met) / r.total)}%` : '-');
const cell = (r: Ratio) => (r.total ? `${r.met}/${r.total}` : '-');
const joined = (rows: CaseScore[], pick: (s: CaseScore) => Ratio): Ratio => ({
  met: sum(rows.map((s) => pick(s).met)),
  total: sum(rows.map((s) => pick(s).total)),
});

export interface FormsRow extends CaseScore {
  ms: number;
}

export function renderForms(
  head: { provider: string; model: string; date: string },
  rows: FormsRow[]
): string {
  const total = (pick: (s: CaseScore) => Ratio) => {
    const r = joined(rows, pick);
    return `${cell(r)} (${pct(r)})`;
  };
  const firstCalls = sum(rows.map((r) => r.firstCalls));
  const strictFirst = sum(rows.map((r) => r.strictFirst));
  const withCalls = rows.filter((r) => r.firstCalls > 0);
  const casesFirst = withCalls.filter((r) => r.strictFirst === r.firstCalls).length;
  const input = sum(rows.map((r) => r.tokens.input));
  const cached = sum(rows.map((r) => r.tokens.cached));
  const causes = new Map<string, number>();
  for (const r of rows)
    for (const cause of r.strictCauses) causes.set(cause, (causes.get(cause) ?? 0) + 1);
  const causeLines = [...causes]
    .sort((a, b) => b[1] - a[1])
    .map(([cause, n]) => `| ${cause.replace(/\|/g, '/')} | ${n} |`);
  return [
    `# Forms eval: ${head.provider} / ${head.model} (${head.date})`,
    '',
    '| case | tasks | forms | fields | strict first | retries | concepts | display | decision | gateway vars | display src | key reuse | type conflicts | key lang | dropped | edge | tokens in/cached/out | ms |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map(
      (r) =>
        `| ${r.id} | ${r.tasks} | ${r.formed} | ${r.fields} | ${r.firstCalls ? `${r.strictFirst}/${r.firstCalls}` : '-'} | ${r.retries} | ${cell(r.concepts)} | ${cell(r.display)} | ${cell(r.decision)} | ${cell(r.gatewayVars)} | ${cell(r.displayValid)} | ${cell(r.keyConsistency)} | ${r.typeConflicts} | ${cell(r.keyLang)} | ${r.dropped} | ${r.error ? `error: ${r.error.replace(/\|/g, '/').slice(0, 80)}` : r.edgeFailures.join('; ') || 'ok'} | ${r.tokens.input}/${r.tokens.cached}/${r.tokens.output} | ${r.ms} |`
    ),
    '',
    '## Summary',
    '',
    '| metric | value |',
    '| --- | --- |',
    `| validFirst (calls) | ${strictFirst}/${firstCalls} (${firstCalls ? Math.round((100 * strictFirst) / firstCalls) : 0}%) |`,
    `| usableFirst (calls, no retry needed) | ${sum(rows.map((r) => r.usableFirst))}/${firstCalls} |`,
    `| validFirst (cases) | ${casesFirst}/${withCalls.length} |`,
    `| validAfterRetry (cases complete) | ${rows.filter((r) => r.complete).length}/${rows.length} |`,
    `| retries | ${sum(rows.map((r) => r.retries))} |`,
    `| coverage | ${total((s) => s.coverage)} |`,
    `| conceptRecall | ${total((s) => s.concepts)} |`,
    `| displayRecall | ${total((s) => s.display)} |`,
    `| decisionCoverage | ${total((s) => s.decision)} |`,
    `| gatewayVarRecall | ${total((s) => s.gatewayVars)} |`,
    `| displayFromUpstream | ${total((s) => s.displayValid)} |`,
    `| keyConsistency | ${total((s) => s.keyConsistency)} |`,
    `| keyLang (English keys) | ${total((s) => s.keyLang)} |`,
    `| type conflicts | ${sum(rows.map((r) => r.typeConflicts))} |`,
    `| droppedFields | ${sum(rows.map((r) => r.dropped))} (repairs at warn: ${sum(rows.map((r) => r.repairs))}) |`,
    `| edge failures | ${sum(rows.map((r) => r.edgeFailures.length))} |`,
    `| tokens in / cached / out | ${input} / ${cached} (${input ? Math.round((100 * cached) / input) : 0}%) / ${sum(rows.map((r) => r.tokens.output))} |`,
    `| latency | mean ${rows.length ? Math.round(sum(rows.map((r) => r.ms)) / rows.length) : 0} ms, max ${Math.max(0, ...rows.map((r) => r.ms))} ms |`,
    '',
    ...(causeLines.length
      ? [
          '## Strict failures of first attempts (cause, calls)',
          '',
          '| cause | calls |',
          '| --- | --- |',
          ...causeLines,
          '',
        ]
      : []),
  ].join('\n');
}
