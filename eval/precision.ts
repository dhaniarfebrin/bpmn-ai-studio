import { z } from 'zod';
import { normalizeRichGraph } from '../src/lib/richGraphNormalize';
import { RichGraph } from '../src/lib/richGraphSchema';
import { validateGraphSemantics } from '../src/lib/semanticValidate';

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

export interface EditResult {
  graph: RichGraph;
  /**
   * 'answer' when the app routed the prompt to a question reply and 'clarify' when it asked
   * the user a question back; both leave the graph alone.
   */
  via: 'answer' | 'clarify' | 'graph';
}
export type EditFn = (graph: RichGraph, prompt: string) => Promise<EditResult>;

export interface StepResult {
  prompt: string;
  via?: EditResult['via'];
  ms: number;
  metrics?: StepMetrics;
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

export function renderResults(
  head: { provider: string; model: string; date: string },
  results: ScenarioResult[],
): string {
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
      rows.push(
        `| ${scenario.id} | ${scenario.locale} | ${index + 1} | ${cell(step.prompt.slice(0, 120))} | ${step.via ?? '-'} | ${
          m ? ratio(m.compliance.met, m.compliance.expected) : '-'
        } | ${m ? ratio(m.precision.clean, m.precision.touched) : '-'} | ${m ? (m.ok ? 'yes' : 'no') : 'error'} | ${step.ms} | ${cell(notes)} |`,
      );
    });
  }
  return [
    `# Precision eval: ${head.provider} / ${head.model} (${head.date})`,
    '',
    '| scenario | locale | step | prompt | via | compliance | precision | ok | ms | notes |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
    `${ok}/${total} steps ok`,
    '',
  ].join('\n');
}
