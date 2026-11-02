import { z } from 'zod';
import { applyDmnOps } from '../src/lib/dmn/dmnApply';
import { emptyDefinitions, serializeDmn } from '../src/lib/dmn/dmnModdle';
import { DmnOpsSchema } from '../src/lib/dmn/dmnOps';
import type { DmnProjection, ProjectedDecision } from '../src/lib/dmn/dmnProject';
import type { DmnIssue } from '../src/lib/dmn/dmnValidate';
import { renderHealth, type RunHead, type RunHealth } from './precision';

// Pure scoring for the live DMN eval. No provider, no I/O: src/lib/evalDmn.test.ts runs without a key.
// Metrics are rule based (no model as judge): see eval/README.md, section DMN.

const Target = z.enum(['none', 'c7', 'c8']);

const Base = z.strictObject({ target: Target, ops: z.array(z.unknown()).min(1) });

const Expect = z.strictObject({
  /** What the call ends in. `applied` is a changed file; `clarify` is a question back. */
  kind: z.enum(['applied', 'clarify']),
  /** A question back also passes, or sample values that the summary calls samples. */
  orSample: z.boolean().optional(),
  /** The request asks for an example: the summary must say so (sample / contoh). */
  sample: z.boolean().optional(),
  /** Decision the checks below are about (name, case-insensitive); default: every decision. */
  decision: z.string().optional(),
  minRules: z.number().int().min(0).optional(),
  maxRules: z.number().int().min(0).optional(),
  inputs: z.number().int().min(1).optional(),
  hitPolicy: z.string().optional(),
  /** The decision ranks (PRIORITY or OUTPUT ORDER) and an output of it lists its values. */
  outputValues: z.boolean().optional(),
  /** Regexes that must match some cell, input expression or literal of the file. */
  cells: z.array(z.string()).optional(),
  /** Regexes that must still match a cell of the file (an edit keeps what it did not touch). */
  kept: z.array(z.string()).optional(),
  /** A row (1-based) of the decision: some cell must match. */
  rowCells: z.array(z.strictObject({ row: z.number().int().min(1), regex: z.string() })).optional(),
  lang: z.enum(['en', 'id']).optional(),
});

const Selection = z.strictObject({ decision: z.string(), row: z.number().int().min(1).optional() });

export const Case = z.strictObject({
  id: z.string().min(1),
  locale: z.enum(['en', 'id']),
  target: Target,
  base: z.string().optional(),
  note: z.string().optional(),
  selection: z.array(Selection).optional(),
  request: z.string().min(1),
  expect: Expect,
});
export type DmnCase = z.infer<typeof Case>;
export type DmnBase = z.infer<typeof Base>;

/** A request for a process and the decisions behind it (the "both" chain). */
export const Chain = z.strictObject({
  id: z.string().min(1),
  locale: z.enum(['en', 'id']),
  request: z.string().min(1),
  /** One regex per decision the router must name; each must also match a Business Rule Task and a decision of the result. */
  names: z.array(z.string().min(1)).min(1),
  /** Regexes that must match some cell of the written decisions. */
  cells: z.array(z.string()).optional(),
});
export type DmnChain = z.infer<typeof Chain>;

const File = z.strictObject({
  description: z.string().optional(),
  bases: z.record(z.string(), Base),
  cases: z.array(Case).min(1),
  chains: z.array(Chain).optional(),
});

/** Fails at load on a malformed case: unknown base, a base whose target differs, a regex that does not compile, a duplicate id. */
export function validateDmnCases(json: unknown): { bases: Record<string, DmnBase>; cases: DmnCase[]; chains: DmnChain[] } {
  const file = File.parse(json);
  const ids = new Set<string>();
  for (const item of file.cases) {
    if (ids.has(item.id)) throw new Error(`duplicate dmn case id: ${item.id}`);
    ids.add(item.id);
    if (item.base !== undefined) {
      const base = file.bases[item.base];
      if (!base) throw new Error(`case ${item.id}: unknown base ${item.base}`);
      if (base.target !== item.target) throw new Error(`case ${item.id}: target ${item.target} differs from base ${item.base}`);
    }
    if (item.selection && !item.base) throw new Error(`case ${item.id}: a selection needs a base`);
    const patterns = [...(item.expect.cells ?? []), ...(item.expect.kept ?? []), ...(item.expect.rowCells ?? []).map((r) => r.regex)];
    for (const pattern of patterns) new RegExp(pattern, 'i');
  }
  for (const chain of file.chains ?? []) {
    if (ids.has(chain.id)) throw new Error(`duplicate dmn id: ${chain.id}`);
    ids.add(chain.id);
    for (const pattern of [...chain.names, ...(chain.cells ?? [])]) new RegExp(pattern, 'i');
  }
  return { bases: file.bases, cases: file.cases, chains: file.chains ?? [] };
}

/** The base's XML, written headless from its ops (no model, ids from the app's own source). */
export async function buildBaseXml(base: DmnBase, name = 'Decisions'): Promise<string> {
  const definitions = emptyDefinitions(base.target, name);
  const applied = applyDmnOps(definitions, DmnOpsSchema.parse(base.ops));
  if (!applied.ok) throw new Error(`base does not apply: ${applied.error.text}`);
  return serializeDmn(definitions);
}

const norm = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const named = (decision: ProjectedDecision, name: string) => norm(decision.name ?? '').includes(norm(name));

/** The ids a case selects, resolved against the projection of its base. */
export function selectionIds(projection: DmnProjection, selection: DmnCase['selection']): string[] {
  const ids: string[] = [];
  for (const pick of selection ?? []) {
    const decision = projection.decisions.find((d) => named(d, pick.decision));
    if (!decision) throw new Error(`selection: no decision named ${pick.decision}`);
    const rule = pick.row !== undefined ? decision.table?.rules[pick.row - 1] : undefined;
    if (pick.row !== undefined && !rule) throw new Error(`selection: ${pick.decision} has no row ${pick.row}`);
    ids.push(rule ? rule.id : decision.id);
  }
  return ids;
}

/** Crude: count common Indonesian vs English function words (same idea as the corpus suite). */
export function textLanguage(text: string): 'id' | 'en' | 'unknown' {
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  const count = (set: string[]) => words.filter((w) => set.includes(w)).length;
  const id = count(['yang', 'dan', 'untuk', 'dengan', 'dari', 'atau', 'jika', 'tabel', 'keputusan', 'ditambahkan', 'diubah', 'aturan', 'baris', 'tolak', 'disetujui', 'cuti']);
  const en = count(['the', 'and', 'for', 'with', 'from', 'or', 'if', 'of', 'added', 'changed', 'rule', 'row', 'table', 'now', 'a']);
  if (id === en) return 'unknown';
  return id > en ? 'id' : 'en';
}

/** What one case did, as the live suite reads it. */
export interface DmnView {
  kind: 'applied' | 'clarify' | 'unsupported' | 'error';
  summary: string;
  /** The file after the change; null unless `applied`. */
  after: DmnProjection | null;
  /** Issues of the file after the change. */
  issues: DmnIssue[];
  /** The first reply was unusable and a plain-text retry ran. */
  schemaRetry: boolean;
  /** A correction turn ran. */
  correction: boolean;
  /** The correction was for ops that did not apply (not for errors the file got). */
  correctionApply: boolean;
  /** The correction was for a FEEL syntax error. */
  correctionFeel: boolean;
  /** The correction was for a ranking table with no output values. */
  correctionRanking: boolean;
  /** Cells the app repaired before applying. */
  repairs: number;
  calls: number;
  ms: number;
  error?: string;
}

export interface DmnRow {
  id: string;
  kind: DmnView['kind'];
  pass: boolean;
  problems: string[];
  /** The first reply parsed, applied and made no errors: no retry and no correction. */
  firstValid: boolean;
  /** The first reply's ops applied (a FEEL error may still have asked for a correction). */
  opsFirst: boolean;
  feelErrors: number;
  feelFirst: boolean;
  /** For a case that expects output values: the first reply had them (no correction for it). Null for the other cases. */
  valuesFirst: boolean | null;
  corrected: boolean;
  repairs: number;
  calls: number;
  ms: number;
  langOk: boolean | null;
}

const cellsOf = (decision: ProjectedDecision): string[] => [
  ...(decision.table?.inputs.map((i) => i.expr) ?? []),
  ...(decision.table?.rules.flatMap((r) => [...r.when, ...r.then]) ?? []),
  ...(decision.literal ? [decision.literal.text] : []),
];

/** Scores one case against what the call did. */
export function scoreDmn(c: DmnCase, view: DmnView): DmnRow {
  const problems: string[] = [];
  const want = c.expect;
  const feelErrors = view.issues.filter((issue) => issue.code === 'feel-syntax').length;
  const sampleSaid = /\b(samples?|example|placeholder)\b|contoh/i.test(view.summary);
  const base = {
    id: c.id,
    kind: view.kind,
    firstValid: !view.schemaRetry && !view.correction && view.kind !== 'error',
    opsFirst: !view.schemaRetry && !view.correctionApply && view.kind !== 'error',
    feelErrors,
    feelFirst: !view.correctionFeel,
    valuesFirst: want.outputValues ? !view.correctionRanking : null,
    corrected: view.correction,
    repairs: view.repairs,
    calls: view.calls,
    ms: view.ms,
  };
  if (view.kind === 'error') return { ...base, pass: false, problems: [view.error ?? 'failed'], langOk: null };

  const askedBack = view.kind === 'clarify' || view.kind === 'unsupported';
  if (want.kind === 'clarify') {
    if (!askedBack && !(want.orSample && sampleSaid)) problems.push(`wanted a question back, got ${view.kind}${sampleSaid ? '' : ' without calling the values samples'}`);
  } else if (view.kind !== 'applied') {
    problems.push(`wanted a change, got ${view.kind}`);
  }

  if (view.kind === 'applied' && view.after) {
    const decisions = want.decision ? view.after.decisions.filter((d) => named(d, want.decision as string)) : view.after.decisions;
    if (decisions.length === 0) problems.push(want.decision ? `no decision named ${want.decision}` : 'no decision');
    const cells = decisions.flatMap(cellsOf);
    const rules = decisions.flatMap((d) => d.table?.rules ?? []);
    if (want.minRules !== undefined && rules.length < want.minRules) problems.push(`${rules.length} rules, wanted at least ${want.minRules}`);
    if (want.maxRules !== undefined && rules.length > want.maxRules) problems.push(`${rules.length} rules, wanted at most ${want.maxRules}`);
    const inputs = decisions[0]?.table?.inputs.length ?? 0;
    if (want.inputs !== undefined && inputs !== want.inputs) problems.push(`${inputs} inputs, wanted ${want.inputs}`);
    if (want.hitPolicy !== undefined && decisions[0]?.table?.hitPolicy !== want.hitPolicy) {
      problems.push(`hit policy ${decisions[0]?.table?.hitPolicy}, wanted ${want.hitPolicy}`);
    }
    if (want.outputValues) {
      const table = decisions[0]?.table;
      const ranks = table?.hitPolicy === 'PRIORITY' || table?.hitPolicy === 'OUTPUT ORDER';
      if (!ranks) problems.push(`hit policy ${table?.hitPolicy}, wanted PRIORITY or OUTPUT ORDER`);
      else if (!table.outputs.some((output) => (output.values ?? []).length > 0)) problems.push('no output lists its values');
    }
    for (const pattern of want.cells ?? []) if (!cells.some((cell) => new RegExp(pattern, 'i').test(cell))) problems.push(`no cell matches /${pattern}/`);
    for (const pattern of want.kept ?? []) if (!cells.some((cell) => new RegExp(pattern, 'i').test(cell))) problems.push(`lost /${pattern}/`);
    for (const { row, regex } of want.rowCells ?? []) {
      const rule = decisions[0]?.table?.rules[row - 1];
      if (!rule || ![...rule.when, ...rule.then].some((cell) => new RegExp(regex, 'i').test(cell))) problems.push(`row ${row} has no cell /${regex}/`);
    }
    if (want.sample && !sampleSaid) problems.push('the summary does not say the values are samples');
  }
  if (feelErrors > 0) problems.push(`${feelErrors} FEEL syntax errors in the file`);

  const spoken = textLanguage(view.summary);
  const langOk = want.lang && view.summary ? spoken === want.lang || spoken === 'unknown' : null;
  if (langOk === false) problems.push(`summary reads ${spoken}, wanted ${want.lang}`);
  return { ...base, pass: problems.length === 0, problems, langOk };
}

export function dmnSummary(rows: DmnRow[]) {
  const n = rows.length || 1;
  const count = (test: (row: DmnRow) => boolean) => rows.filter(test).length;
  return {
    cases: rows.length,
    pass: count((r) => r.pass),
    firstValid: count((r) => r.firstValid),
    opsFirst: count((r) => r.opsFirst),
    feelFirst: count((r) => r.feelFirst),
    valuesCases: count((r) => r.valuesFirst !== null),
    valuesFirst: count((r) => r.valuesFirst === true),
    feelClean: count((r) => r.feelErrors === 0),
    corrected: count((r) => r.corrected),
    repaired: count((r) => r.repairs > 0),
    callsPerCase: rows.reduce((sum, r) => sum + r.calls, 0) / n,
    msMedian: [...rows.map((r) => r.ms)].sort((a, b) => a - b)[Math.floor(rows.length / 2)] ?? 0,
  };
}

export function renderDmn(head: RunHead & { promptHash?: string }, rows: DmnRow[], health?: RunHealth): string {
  const s = dmnSummary(rows);
  const pct = (k: number) => `${k}/${s.cases} (${Math.round((100 * k) / (s.cases || 1))}%)`;
  const lines = [
    `# DMN eval: ${head.provider} ${head.model}, ${head.date}${head.tag ? `, ${head.tag}` : ''}${head.promptHash ? `, prompt ${head.promptHash}` : ''}`,
    '',
    ...(health ? [renderHealth(health), ''] : []),
    '| case | outcome | pass | first valid | FEEL errors | corrected | repaired cells | calls | ms | problems |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map(
      (r) =>
        `| ${r.id} | ${r.kind} | ${r.pass ? 'yes' : 'NO'} | ${r.firstValid ? 'yes' : 'no'} | ${r.feelErrors} | ${r.corrected ? 'yes' : 'no'} | ${r.repairs} | ${r.calls} | ${r.ms} | ${r.problems.join('; ')} |`,
    ),
    '',
    `- cases passing: ${pct(s.pass)}`,
    `- ops valid on the first reply (no schema retry, no apply failure): ${pct(s.opsFirst)}`,
    `- first reply needed nothing (no retry, no correction): ${pct(s.firstValid)}`,
    `- no FEEL syntax correction asked for: ${pct(s.feelFirst)}; no FEEL syntax error left in the file: ${pct(s.feelClean)}`,
    ...(s.valuesCases > 0 ? [`- output values given on the first reply (cases that expect them): ${s.valuesFirst}/${s.valuesCases}`] : []),
    `- correction turn used: ${pct(s.corrected)}; cases where the app repaired cells: ${pct(s.repaired)}`,
    `- calls per case: ${s.callsPerCase.toFixed(2)}; median latency ${s.msMedian} ms`,
    '',
  ];
  return lines.join('\n');
}

/** What one "both" request did. */
export interface ChainView {
  /** Kind the router chose and the decision names it gave. */
  routed: string;
  steps: string[];
  /** Business Rule Task names of the diagram the first call made. */
  tasks: string[];
  /** Decision names and cells of the file the second call wrote; null when it wrote none. */
  decisions: { name: string; cells: string[] }[] | null;
  /** How the second call ended when it wrote none. */
  second?: string;
  calls: number;
  ms: number;
  error?: string;
}

export interface ChainRow {
  id: string;
  pass: boolean;
  problems: string[];
  routedBoth: boolean;
  /** Steps that match a Business Rule Task by name, and a written decision. */
  linked: number;
  calls: number;
  ms: number;
}

export function scoreChain(chain: DmnChain, view: ChainView): ChainRow {
  const problems: string[] = [];
  if (view.error) return { id: chain.id, pass: false, problems: [view.error], routedBoth: false, linked: 0, calls: view.calls, ms: view.ms };
  const routedBoth = view.routed === 'both';
  if (!routedBoth) problems.push(`router chose ${view.routed}`);
  if (view.steps.length === 0) problems.push('the router named no decision');
  let linked = 0;
  for (const pattern of chain.names) {
    const re = new RegExp(pattern, 'i');
    const step = view.steps.find((name) => re.test(name));
    if (!step) {
      problems.push(`no routed decision matches /${pattern}/`);
      continue;
    }
    const taskOk = view.tasks.some((task) => norm(task) === norm(step));
    const decisionOk = view.decisions?.some((d) => norm(d.name) === norm(step) || norm(d.name).includes(norm(step)) || norm(step).includes(norm(d.name))) ?? false;
    if (!taskOk) problems.push(`no Business Rule Task named "${step}"`);
    if (!decisionOk) problems.push(`no decision named "${step}"${view.second ? ` (second call: ${view.second})` : ''}`);
    if (taskOk && decisionOk) linked += 1;
  }
  const cells = (view.decisions ?? []).flatMap((d) => d.cells);
  for (const pattern of chain.cells ?? []) if (!cells.some((cell) => new RegExp(pattern, 'i').test(cell))) problems.push(`no cell matches /${pattern}/`);
  return { id: chain.id, pass: problems.length === 0, problems, routedBoth, linked, calls: view.calls, ms: view.ms };
}

export function renderChains(head: RunHead, rows: ChainRow[]): string {
  return [
    `# DMN both chain: ${head.provider} ${head.model}, ${head.date}${head.tag ? `, ${head.tag}` : ''}`,
    '',
    '| request | pass | router said both | linked | calls | ms | problems |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map((r) => `| ${r.id} | ${r.pass ? 'yes' : 'NO'} | ${r.routedBoth ? 'yes' : 'no'} | ${r.linked} | ${r.calls} | ${r.ms} | ${r.problems.join('; ')} |`),
    '',
    `- passing: ${rows.filter((r) => r.pass).length}/${rows.length}; calls per request: ${(rows.reduce((n, r) => n + r.calls, 0) / (rows.length || 1)).toFixed(2)}`,
    '',
  ].join('\n');
}

// ---- routing --------------------------------------------------------------

export interface RoutingCase {
  id: string;
  prompt: string;
  gate: boolean;
  kind: 'bpmn' | 'dmn' | 'both' | 'talk';
  /** The Decisions workspace is open (with one decision) when the prompt is sent. */
  workspace?: boolean;
  note?: string;
}

export interface RouteRow {
  id: string;
  gate: boolean;
  /** The pre-check opened (a router call was made or would be). */
  hit: boolean;
  expected: RoutingCase['kind'];
  /** `talk` or the kind of a modify reply; null when the router was not called or failed. */
  got: RoutingCase['kind'] | null;
  named: number;
  pass: boolean | null;
}

const needsDecisions = (kind: string | null) => kind === 'dmn' || kind === 'both';

export function routingSummary(rows: RouteRow[]) {
  const ratio = (k: number, n: number) => (n === 0 ? null : k / n);
  const tp = rows.filter((r) => r.gate && r.hit).length;
  const fn = rows.filter((r) => r.gate && !r.hit).length;
  const fp = rows.filter((r) => !r.gate && r.hit).length;
  const called = rows.filter((r) => r.got !== null);
  const wantsDmn = called.filter((r) => needsDecisions(r.expected));
  const sentDmn = called.filter((r) => needsDecisions(r.got));
  return {
    gate: { tp, fn, fp, tn: rows.filter((r) => !r.gate && !r.hit).length, precision: ratio(tp, tp + fp), recall: ratio(tp, tp + fn) },
    router: {
      calls: called.length,
      accuracy: ratio(called.filter((r) => r.got === r.expected).length, called.length),
      precision: ratio(sentDmn.filter((r) => needsDecisions(r.expected)).length, sentDmn.length),
      recall: ratio(wantsDmn.filter((r) => needsDecisions(r.got)).length, wantsDmn.length),
      // A router call on a prompt that is a plain diagram request: the cost of an open gate.
      wasted: called.filter((r) => r.expected === 'bpmn').length,
      plainSentToDmn: called.filter((r) => r.expected === 'bpmn' && needsDecisions(r.got)).length,
    },
  };
}

export function renderRouting(head: RunHead, rows: RouteRow[]): string {
  const s = routingSummary(rows);
  const f = (v: number | null) => (v === null ? 'n/a' : `${(100 * v).toFixed(0)}%`);
  return [
    `# Routing eval: ${head.provider} ${head.model}, ${head.date}${head.tag ? `, ${head.tag}` : ''}`,
    '',
    '| prompt | gate wanted | gate opened | expected | router said | ok |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows.map((r) => `| ${r.id} | ${r.gate ? 'yes' : 'no'} | ${r.hit ? 'yes' : 'no'} | ${r.expected} | ${r.got ?? '-'}${r.named ? ` (+${r.named} named)` : ''} | ${r.pass === null ? '-' : r.pass ? 'yes' : 'NO'} |`),
    '',
    `- gate: precision ${f(s.gate.precision)} (${s.gate.tp} true, ${s.gate.fp} false opens), recall ${f(s.gate.recall)} (${s.gate.fn} missed)`,
    `- router: ${s.router.calls} calls, accuracy ${f(s.router.accuracy)}, precision for dmn/both ${f(s.router.precision)}, recall for dmn/both ${f(s.router.recall)}`,
    `- router calls on plain diagram prompts (cost of an open gate): ${s.router.wasted}; of those routed to dmn/both: ${s.router.plainSentToDmn}`,
    '',
  ].join('\n');
}
