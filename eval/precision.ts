import { z } from 'zod';
import { normalizeRichGraph } from '../src/lib/richGraphNormalize';
import { RichGraph } from '../src/lib/richGraphSchema';
import { validateGraphSemantics } from '../src/lib/semanticValidate';
import { OPS_FALLBACK_CLASSES, parseOpsFallback, type OpsFallbackClass } from '../src/lib/opsFallback';

// Pure scoring for the live precision eval. No provider, no I/O: the unit test
// (src/lib/evalPrecision.test.ts) runs without a key.

export type Locale = 'en' | 'id';

const Expect = z.strictObject({
  changed: z.array(z.string().min(1)).optional(),
  unchanged: z.array(z.string().min(1)).optional(),
  pools: z.array(z.string().min(1)).optional(),
  lanes: z.array(z.string().min(1)).optional(),
});

const Scenario = z.strictObject({
  id: z.string().min(1),
  locale: z.enum(['en', 'id']),
  steps: z.array(z.strictObject({ prompt: z.string().min(1), expect: Expect })).min(1),
});

export type StepExpect = z.infer<typeof Expect>;
export type Scenario = z.infer<typeof Scenario>;

export interface StepMetrics {
  /** Expected changes present: `met` of `expected` (changed + pools + lanes names). */
  compliance: { met: number; expected: number };
  /** Touched names inside the allowed set: `clean` of `touched`. */
  precision: { clean: number; touched: number };
  ok: boolean;
  touched: string[];
  missing: string[];
  unexpected: string[];
}

// ---- names -----------------------------------------------------------------

export function normName(name: string): string {
  return name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

// Equal, or one contains the other when the shorter has 4+ characters.
function looseMatch(a: string, b: string): boolean {
  const x = normName(a);
  const y = normName(b);
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length >= 4 && long.includes(short);
}

const exactMatch = (a: string, b: string) => normName(a) === normName(b);

// ---- graph diff by name ----------------------------------------------------

interface Item {
  id: string;
  name: string;
  sig: string;
}

interface Pairing {
  pairs: [Item, Item][];
  removed: Item[];
  added: Item[];
}

// Pair by id first; leftovers with the same name are id churn, not a change.
function pair(before: Item[], after: Item[]): Pairing {
  const left = new Map(after.map((item) => [item.id, item]));
  const pairs: [Item, Item][] = [];
  const gone: Item[] = [];
  for (const b of before) {
    const a = left.get(b.id);
    if (a) {
      left.delete(b.id);
      pairs.push([b, a]);
    } else gone.push(b);
  }
  const removed: Item[] = [];
  for (const b of gone) {
    const same = [...left.values()].find((a) => exactMatch(a.name, b.name));
    if (same) {
      left.delete(same.id);
      pairs.push([b, same]);
    } else removed.push(b);
  }
  return { pairs, removed, added: [...left.values()] };
}

function namesOf({ pairs, removed, added }: Pairing): string[] {
  const out = removed.map((item) => item.name);
  for (const [b, a] of pairs) {
    if (!exactMatch(b.name, a.name)) out.push(b.name, a.name);
    else if (b.sig !== a.sig) out.push(b.name);
  }
  return [...out, ...added.map((item) => item.name)];
}

/**
 * Names of elements, lanes and pools that were added, removed, renamed, retyped
 * or moved to another lane. Flows, descriptions, layout and meta are ignored.
 */
export function touchedNames(before: RichGraph, after: RichGraph): string[] {
  const lanes = pair(
    (before.lanes ?? []).map((l) => ({ id: l.id, name: l.name, sig: '' })),
    (after.lanes ?? []).map((l) => ({ id: l.id, name: l.name, sig: '' })),
  );
  // Compare lane membership in the "before" id space so a renamed lane does not touch its elements.
  const laneInBefore = new Map(lanes.pairs.map(([b, a]) => [a.id, b.id]));
  const elements = pair(
    before.elements.filter((e) => normName(e.name)).map((e) => ({ id: e.id, name: e.name, sig: `${e.type}|${e.laneId ?? ''}` })),
    after.elements
      .filter((e) => normName(e.name))
      .map((e) => ({ id: e.id, name: e.name, sig: `${e.type}|${(e.laneId && laneInBefore.get(e.laneId)) ?? e.laneId ?? ''}` })),
  );
  const pools = pair(
    (before.pools ?? []).map((p) => ({ id: p.id, name: p.name, sig: '' })),
    (after.pools ?? []).map((p) => ({ id: p.id, name: p.name, sig: '' })),
  );
  const seen = new Set<string>();
  return [...namesOf(elements), ...namesOf(lanes), ...namesOf(pools)].filter((name) => {
    const key = normName(name);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// ---- scoring ---------------------------------------------------------------

export function scoreStep(before: RichGraph, after: RichGraph, expect: StepExpect): StepMetrics {
  const touched = touchedNames(before, after);
  const changed = expect.changed ?? [];
  const pools = expect.pools ?? [];
  const lanes = expect.lanes ?? [];
  const unchanged = expect.unchanged ?? [];

  const poolNames = (after.pools ?? []).map((p) => p.name);
  const laneNames = (after.lanes ?? []).map((l) => l.name);
  const missing = [
    ...changed.filter((name) => !touched.some((t) => looseMatch(t, name))),
    ...pools.filter((name) => !poolNames.some((p) => looseMatch(p, name))),
    ...lanes.filter((name) => !laneNames.some((l) => looseMatch(l, name))),
  ];
  const allowed = [...changed, ...pools, ...lanes];
  const unexpected = touched.filter(
    (name) => unchanged.some((u) => exactMatch(u, name)) || !allowed.some((a) => looseMatch(a, name)),
  );

  const expected = allowed.length;
  return {
    compliance: { met: expected - missing.length, expected },
    precision: { clean: touched.length - unexpected.length, touched: touched.length },
    ok: missing.length === 0 && unexpected.length === 0,
    touched,
    missing,
    unexpected,
  };
}

// ---- loading and validation ------------------------------------------------

/** Parses the base graphs and checks they are semantically clean. Returns them normalized. */
export function loadBases(data: unknown): Record<Locale, RichGraph> {
  const parsed = z.strictObject({ en: RichGraph, id: RichGraph }).parse(data);
  for (const locale of ['en', 'id'] as const) {
    const graph = normalizeRichGraph(parsed[locale]).graph;
    const errors = validateGraphSemantics(graph).filter((issue) => issue.severity === 'error');
    if (errors.length) throw new Error(`base ${locale}: ${errors.map((e) => e.message).join('; ')}`);
    parsed[locale] = graph;
  }
  return parsed;
}

function baseNames(graph: RichGraph): string[] {
  return [
    ...graph.elements.map((e) => e.name),
    ...(graph.lanes ?? []).map((l) => l.name),
    ...(graph.pools ?? []).map((p) => p.name),
  ];
}

export function validateScenarios(data: unknown, bases: Record<Locale, RichGraph>): Scenario[] {
  const scenarios = z.array(Scenario).min(1).parse(data);
  const ids = new Set<string>();
  for (const scenario of scenarios) {
    if (ids.has(scenario.id)) throw new Error(`duplicate scenario id ${scenario.id}`);
    ids.add(scenario.id);
    scenario.steps.forEach((step, index) => {
      const where = `${scenario.id} step ${index + 1}`;
      const { changed = [], unchanged = [] } = step.expect;
      for (const name of unchanged) {
        if (changed.some((c) => exactMatch(c, name))) throw new Error(`${where}: "${name}" is both changed and unchanged`);
        // Later steps start from a model-edited graph, so only step 1 is checked against the base.
        if (index === 0 && !baseNames(bases[scenario.locale]).some((n) => exactMatch(n, name))) {
          throw new Error(`${where}: unchanged "${name}" is not in the ${scenario.locale} base graph`);
        }
      }
    });
  }
  return scenarios;
}

// ---- running ---------------------------------------------------------------

/** How the app handled one edit prompt, read from the transport calls and diagnostics of that step. */
export interface StepStats {
  route: 'ops' | 'full' | 'answer' | 'clarify';
  /**
   * Set when an edit went through the ops route and still ended in a full-graph edit: the class
   * of the failure, or 'needs-full' when the model asked for the full graph itself.
   */
  fallback?: OpsFallbackClass | 'needs-full';
  /** Model calls that returned usage: every attempt of every retry counts. */
  calls: number;
  input: number;
  output: number;
  cached: number;
  /** A repair pass ran after the edit. */
  repaired: boolean;
  /** Transport functions in the order the app called them. */
  sequence: string[];
}

/** The transport functions that mark a route; the live harness records them in call order. */
export const ROUTE_CALLS = [
  'determineIntent',
  'explainRichGraph',
  'proposeGraphOps',
  'editRichGraph',
  'repairRichGraph',
] as const;

export function deriveStats(step: {
  /** `ROUTE_CALLS` names in the order the app called them. */
  sequence: string[];
  outcome: 'answer' | 'clarify' | 'graph';
  /** One entry per model call that reported usage. */
  usages: { input: number; output: number; cachedInput?: number }[];
  diagnostics: { message: string; detail?: string }[];
}): StepStats {
  const { sequence, outcome, usages, diagnostics } = step;
  const route: StepStats['route'] =
    outcome === 'graph' ? (sequence.includes('editRichGraph') ? 'full' : 'ops') : outcome;
  let fallback: StepStats['fallback'];
  if (route === 'full' && sequence.includes('proposeGraphOps')) {
    const logged = diagnostics.find((entry) => entry.message === 'Ops fallback');
    fallback = parseOpsFallback(logged?.detail) ?? 'needs-full';
  }
  return {
    route,
    ...(fallback ? { fallback } : {}),
    calls: usages.length,
    input: sum(usages.map((usage) => usage.input)),
    output: sum(usages.map((usage) => usage.output)),
    cached: sum(usages.map((usage) => usage.cachedInput ?? 0)),
    repaired: sequence.includes('repairRichGraph'),
    sequence,
  };
}

export interface EditResult {
  graph: RichGraph;
  /**
   * 'answer' when the app routed the prompt to a question reply and 'clarify' when it asked
   * the user a question back; both leave the graph alone.
   */
  via: 'answer' | 'clarify' | 'graph';
  stats?: StepStats;
}
export type EditFn = (graph: RichGraph, prompt: string) => Promise<EditResult>;

export interface StepResult {
  prompt: string;
  via?: EditResult['via'];
  ms: number;
  metrics?: StepMetrics;
  stats?: StepStats;
}

export interface ScenarioResult {
  id: string;
  locale: Locale;
  steps: StepResult[];
  /** A provider or transport failure; the rest of the chain is skipped. */
  error?: string;
}

export async function runScenario(scenario: Scenario, base: RichGraph, edit: EditFn): Promise<ScenarioResult> {
  const result: ScenarioResult = { id: scenario.id, locale: scenario.locale, steps: [] };
  let graph = base;
  for (const step of scenario.steps) {
    const started = Date.now();
    try {
      const out = await edit(graph, step.prompt);
      result.steps.push({
        prompt: step.prompt,
        via: out.via,
        ms: Date.now() - started,
        metrics: scoreStep(graph, out.graph, step.expect),
        ...(out.stats ? { stats: out.stats } : {}),
      });
      graph = out.graph;
    } catch (error) {
      result.steps.push({ prompt: step.prompt, ms: Date.now() - started });
      result.error = error instanceof Error ? error.message : String(error);
      break;
    }
  }
  return result;
}

// ---- report ----------------------------------------------------------------

const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
const ratio = (n: number, d: number) => `${n}/${d}`;
const percent = (n: number, d: number) => (d === 0 ? '-' : `${((n / d) * 100).toFixed(1)}%`);
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

// Ops failures a correction pass could address: the plan was unusable or invalid.
const OPS_INVALID: OpsFallbackClass[] = [
  'format',
  'apply-unsupported',
  'apply-semantic-new',
  'apply-semantic-preexisting',
];

export interface RunSummary {
  steps: number;
  /** Steps run without stats: a dry run, or an error before any were read. */
  unmeasured: number;
  /** Steps that returned a graph by the ops route or the full route. */
  edits: number;
  routes: Record<StepStats['route'], number>;
  /** Edits that asked the model for an ops plan first. */
  opsAttempts: number;
  fallbacks: Record<OpsFallbackClass | 'needs-full', number>;
  /** format + apply-* failures, with and without those the base graph already had. */
  opsInvalid: { count: number; withoutPreexisting: number };
  calls: { total: number; perEdit: number };
  tokens: { input: number; output: number; cached: number };
  ms: { mean: number; median: number; max: number };
}

export function summarize(results: ScenarioResult[]): RunSummary {
  const steps = results.flatMap((scenario) => scenario.steps);
  const measured = steps.flatMap((step) => (step.stats ? [step.stats] : []));
  const routes = { ops: 0, full: 0, answer: 0, clarify: 0 };
  const fallbacks = Object.fromEntries(
    [...OPS_FALLBACK_CLASSES, 'needs-full'].map((key) => [key, 0]),
  ) as RunSummary['fallbacks'];
  for (const stats of measured) {
    routes[stats.route]++;
    if (stats.fallback) fallbacks[stats.fallback]++;
  }
  const edits = measured.filter((stats) => stats.route === 'ops' || stats.route === 'full');
  const invalid = sum(OPS_INVALID.map((key) => fallbacks[key]));
  const times = steps.map((step) => step.ms).sort((a, b) => a - b);
  return {
    steps: steps.length,
    unmeasured: steps.length - measured.length,
    edits: edits.length,
    routes,
    opsAttempts: edits.filter((stats) => stats.route === 'ops' || stats.fallback).length,
    fallbacks,
    opsInvalid: { count: invalid, withoutPreexisting: invalid - fallbacks['apply-semantic-preexisting'] },
    calls: {
      total: sum(measured.map((stats) => stats.calls)),
      perEdit: edits.length ? sum(edits.map((stats) => stats.calls)) / edits.length : 0,
    },
    tokens: {
      input: sum(measured.map((stats) => stats.input)),
      output: sum(measured.map((stats) => stats.output)),
      cached: sum(measured.map((stats) => stats.cached)),
    },
    ms: {
      mean: times.length ? sum(times) / times.length : 0,
      median: times.length ? times[Math.floor((times.length - 1) / 2)] : 0,
      max: times.length ? times[times.length - 1] : 0,
    },
  };
}

function renderSummary(summary: RunSummary): string[] {
  const { routes, fallbacks, opsInvalid, calls, tokens, ms, edits } = summary;
  const fellBack = sum([...OPS_FALLBACK_CLASSES, 'needs-full' as const].map((key) => fallbacks[key]));
  return [
    '## Summary',
    '',
    `- steps: ${summary.steps} (measured ${summary.steps - summary.unmeasured}); edits: ${edits}`,
    `- routes: ops ${routes.ops}, full ${routes.full}, answer ${routes.answer}, clarify ${routes.clarify}`,
    `- ops attempts: ${summary.opsAttempts}; ended in a full-graph edit: ${fellBack}`,
    `- ops-invalid (format + apply-*): ${opsInvalid.count}/${edits} edits = ${percent(opsInvalid.count, edits)}; without failures the base graph already had: ${opsInvalid.withoutPreexisting}/${edits} = ${percent(opsInvalid.withoutPreexisting, edits)}`,
    `- LLM calls: ${calls.total} total, ${calls.perEdit.toFixed(2)} per edit`,
    `- tokens: input ${tokens.input} (cached ${tokens.cached}), output ${tokens.output}`,
    `- latency per step: mean ${Math.round(ms.mean)} ms, median ${ms.median} ms, max ${ms.max} ms`,
    '',
    '| fallback class | steps |',
    '| --- | --- |',
    ...[...OPS_FALLBACK_CLASSES, 'needs-full' as const].map((key) => `| ${key} | ${fallbacks[key]} |`),
    '',
  ];
}

/** What a suite triggered beyond its own metrics: a provider that truncates or ignores JSON mode shows here. */
export interface RunHealth {
  /** Provider calls made, and how many ended with finishReason 'length'. */
  calls: number;
  finishLength: number;
  jsonUnsupported: number;
  schemaRetries: number;
  truncationRetries: number;
}

export interface RunHead {
  provider: string;
  model: string;
  date: string;
  /** LIVE_EVAL_TAG, to tell reruns apart. */
  tag?: string;
}

const renderHead = (title: string, head: RunHead) =>
  `# ${title}: ${head.provider} / ${head.model} (${head.date})${head.tag ? ` [${head.tag}]` : ''}`;

export function renderHealth(health?: RunHealth): string[] {
  if (!health) return [];
  return [
    `Health: ${health.calls} provider calls, finishReason length ${health.finishLength}, JSON mode unsupported ${health.jsonUnsupported}, schema retry ${health.schemaRetries}, truncation retry ${health.truncationRetries}`,
    '',
  ];
}

export interface CorpusRow {
  id: string;
  ms: number;
  calls: number;
  input: number;
  cached: number;
  output: number;
  elements: number;
  lanes: number;
  pools: number;
  /** Semantic errors after normalize, and layout issues (-1 when layout failed). */
  semanticErrors: number;
  layoutIssues: number;
}

export function renderCorpus(head: RunHead, rows: CorpusRow[], health?: RunHealth): string {
  const clean = rows.filter((row) => row.semanticErrors === 0 && row.layoutIssues === 0).length;
  return [
    renderHead('Corpus eval', head),
    '',
    ...renderHealth(health),
    '| prompt | ms | calls | tokens in/cached/out | elements | lanes | pools | semantic errors | layout issues |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map(
      (row) =>
        `| ${row.id} | ${row.ms} | ${row.calls} | ${row.input}/${row.cached}/${row.output} | ${row.elements} | ${row.lanes} | ${row.pools} | ${row.semanticErrors} | ${row.layoutIssues} |`,
    ),
    '',
    `${clean}/${rows.length} prompts with no semantic or layout issue`,
    `calls ${sum(rows.map((row) => row.calls))}, tokens in ${sum(rows.map((row) => row.input))} (cached ${sum(rows.map((row) => row.cached))}), out ${sum(rows.map((row) => row.output))}, mean ${rows.length ? Math.round(sum(rows.map((row) => row.ms)) / rows.length) : 0} ms`,
    '',
  ].join('\n');
}

export function renderResults(head: RunHead, results: ScenarioResult[], health?: RunHealth): string {
  const rows: string[] = [];
  let ok = 0;
  let total = 0;
  for (const scenario of results) {
    scenario.steps.forEach((step, index) => {
      total++;
      const m = step.metrics;
      if (m?.ok) ok++;
      const notes = m
        ? [m.missing.length ? `missing: ${m.missing.join(', ')}` : '', m.unexpected.length ? `unexpected: ${m.unexpected.join(', ')}` : '']
            .filter(Boolean)
            .join('; ')
        : `error: ${scenario.error ?? ''}`;
      const st = step.stats;
      const stat = st
        ? `${st.route} | ${st.fallback ?? '-'} | ${st.calls} | ${st.input}/${st.cached}/${st.output}`
        : '- | - | - | -';
      rows.push(
        `| ${scenario.id} | ${scenario.locale} | ${index + 1} | ${cell(step.prompt.slice(0, 120))} | ${step.via ?? '-'} | ${
          m ? ratio(m.compliance.met, m.compliance.expected) : '-'
        } | ${m ? ratio(m.precision.clean, m.precision.touched) : '-'} | ${m ? (m.ok ? 'yes' : 'no') : 'error'} | ${step.ms} | ${stat} | ${cell(notes)} |`,
      );
    });
  }
  return [
    renderHead('Precision eval', head),
    '',
    ...renderHealth(health),
    '| scenario | locale | step | prompt | via | compliance | precision | ok | ms | route | fallback | calls | tokens in/cached/out | notes |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
    `${ok}/${total} steps ok`,
    '',
    ...renderSummary(summarize(results)),
  ].join('\n');
}
