import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { afterAll, describe, expect, it, vi } from 'vitest';
import corpus from './corpus.json';
import basesJson from './bases.json';
import scenariosJson from './scenarios.json';
import formsJson from './forms.json';
import { caseGraph, renderForms, scoreCase, validateFormsCases } from './forms';
import type { CollectCall, FormsRow } from './forms';
import { FORMS_SYSTEM_PROMPT } from '@/lib/forms/formSkill';
import {
  ROUTE_CALLS,
  deriveStats,
  loadBases,
  renderCorpus,
  renderResults,
  runScenario,
  validateScenarios,
} from './precision';
import type { CorpusRow, EditFn, ScenarioResult } from './precision';
import { getDiagnostics, subscribeDiagnostics, type DiagnosticEntry } from '@/lib/diagnostics';
import type { UsageTotals } from '@/lib/usage';
import { runModel } from '@/features/chat/submit/runModel';
import type { SubmitContext } from '@/features/chat/submit/types';
import { analyzeRichGraph } from '@/lib/llmTransport';
import { normalizeRichGraph } from '@/lib/richGraphNormalize';
import { validateGraphSemantics } from '@/lib/semanticValidate';
import { richGraphToRenderGraph } from '@/lib/richGraphToRender';
import { graphToXml } from '@/lib/graphToXml';
import { autoLayoutXml } from '@/lib/autoLayout';
import { validateLayoutXml } from '@/lib/layoutValidate';
import { useAppStore } from '@/store/useAppStore';
import { getAdapter } from '@/lib/providers';
import { buildFormContext } from '@/lib/forms/formContext';
import { FormGenerationError, generateForms } from '@/lib/forms/formTransport';
import type { ProviderId } from '@/lib/providers';

// Records which transport functions the app calls, in order, without changing what they do.
// It also keeps the reply of every `collectStream` call, which the forms eval scores.
// A replay (LIVE_EVAL_REPLAY) answers `collectStream` from recorded replies instead of calling a provider.
const routeTrace = vi.hoisted(() => ({
  calls: [] as string[],
  collect: [] as CollectCall[],
  replay: null as CollectCall[] | null,
}));
vi.mock('@/lib/llmTransport', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return Object.fromEntries(
    Object.entries(actual).map(([name, value]) => [
      name,
      typeof value === 'function'
        ? (...args: unknown[]) => {
            routeTrace.calls.push(name);
            if (name === 'collectStream' && routeTrace.replay) {
              const next = routeTrace.replay.shift();
              if (!next) throw new Error('replay: the code made more model calls than were recorded');
              routeTrace.collect.push(next);
              return Promise.resolve({ text: next.text, finishReason: next.finishReason });
            }
            const result = (value as (...a: unknown[]) => unknown)(...args);
            if (name !== 'collectStream') return result;
            const started = Date.now();
            const json = !!(args[3] as { json?: boolean } | undefined)?.json;
            return (result as Promise<{ text: string; finishReason?: string }>).then((reply) => {
              routeTrace.collect.push({
                json,
                text: reply.text,
                finishReason: reply.finishReason,
                ms: Date.now() - started,
              });
              return reply;
            });
          }
        : value,
    ]),
  );
});

// LIVE_EVAL_PREAMBLE=1 puts the assistant preamble of another branch in front of the forms prompt, the way
// it will be sent once that branch lands, to measure the forms prompt behind it.
vi.mock('@/lib/forms/formSkill', async (importOriginal) => {
  const actual = await importOriginal<{ FORMS_SYSTEM_PROMPT: string }>();
  if (!process.env.LIVE_EVAL_PREAMBLE) return actual;
  const { ASSISTANT_SCOPE } = await import('./assistantScope');
  return { ...actual, FORMS_SYSTEM_PROMPT: `${ASSISTANT_SCOPE}\n\n${actual.FORMS_SYSTEM_PROMPT}` };
});

interface Entry {
  id: string;
  prompt: string;
  vague?: boolean;
  expect?: {
    minElements: number;
    minLanes?: number;
    minPools?: number;
    types?: string[];
    timerBoundary?: boolean;
    errorBoundary?: boolean;
  };
}

// Live runs are opt-in: no key, no suite. The key is never logged.
const key = process.env.LIVE_EVAL_KEY;
const provider = (process.env.LIVE_EVAL_PROVIDER || 'deepseek') as ProviderId;
const model = process.env.LIVE_EVAL_MODEL || undefined;

function configureStore() {
  useAppStore.setState({
    provider,
    apiKey: key,
    isConfigured: true,
    availableModels: [],
    routerBaseUrl: '',
    routerModels: [],
    sessionTokens: 0,
    lastUsage: null,
  });
}

// Crude: count common Indonesian vs English function words.
function descriptionLanguage(text: string): 'id' | 'en' | 'unknown' {
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  const count = (set: string[]) => words.filter((w) => set.includes(w)).length;
  const id = count(['yang', 'dan', 'untuk', 'dengan', 'dari', 'oleh', 'karyawan', 'proses', 'atau', 'jika']);
  const en = count(['the', 'and', 'for', 'with', 'from', 'by', 'process', 'or', 'if', 'of']);
  if (id === en) return 'unknown';
  return id > en ? 'id' : 'en';
}

// Usage of every model call made while the watcher runs; the store reports one per finished call.
function watchUsage() {
  const usages: UsageTotals[] = [];
  const stop = useAppStore.subscribe((state, prev) => {
    if (state.lastUsage && state.lastUsage !== prev.lastUsage) usages.push(state.lastUsage);
  });
  return { usages, stop };
}

// Results land in eval/results (ignored by the repo), named by date and model. A unique name adds the
// time and the LIVE_EVAL_TAG label, so a run never overwrites another one of the same day.
const tag = process.env.LIVE_EVAL_TAG?.replace(/[^\w.-]+/g, '-') || undefined;

function resultPath(suffix: string, ext = 'md', unique = false) {
  const now = new Date();
  const date = now.toISOString().slice(0, 10);
  const time = now.toISOString().slice(11, 16).replace(':', '');
  const name = (model ?? getAdapter(provider).defaultModel).replace(/[^\w.-]+/g, '-');
  const dir = path.join(import.meta.dirname, 'results');
  mkdirSync(dir, { recursive: true });
  const stamp = unique ? `${date}-${time}` : date;
  return path.join(dir, `${stamp}-${name}${suffix}${unique && tag ? `-${tag}` : ''}.${ext}`);
}

function writeResults(
  suffix: string,
  render: (head: { provider: string; model: string; date: string }) => string,
  unique = false,
) {
  const date = new Date().toISOString().slice(0, 10);
  const name = model ?? getAdapter(provider).defaultModel;
  const file = resultPath(suffix, 'md', unique);
  writeFileSync(file, render({ provider, model: name, date }));
  console.log(`eval results: ${file}`);
}

describe.skipIf(!key)('live corpus', () => {
  const rows: CorpusRow[] = [];

  afterAll(() => {
    if (rows.length) writeResults('-corpus', (head) => renderCorpus(head, rows));
  });

  it.each(corpus as Entry[])('$id', async ({ id, prompt, vague, expect: want }) => {
    vi.stubGlobal('Worker', undefined); // autoLayoutXml runs inline
    configureStore();

    const watcher = watchUsage();
    const started = Date.now();
    let raw;
    try {
      raw = await analyzeRichGraph(prompt, model);
    } finally {
      watcher.stop();
    }
    const ms = Date.now() - started;
    const { graph } = normalizeRichGraph(raw);

    const errors = validateGraphSemantics(graph).filter((i) => i.severity === 'error');
    const base = graphToXml(richGraphToRenderGraph(graph));
    const layout = await autoLayoutXml(base);
    const check = layout.ok ? await validateLayoutXml(layout.xml) : null;

    const lanes = graph.lanes?.length ?? 0;
    rows.push({
      id,
      ms,
      calls: watcher.usages.length,
      input: watcher.usages.reduce((n, u) => n + u.input, 0),
      cached: watcher.usages.reduce((n, u) => n + (u.cachedInput ?? 0), 0),
      output: watcher.usages.reduce((n, u) => n + u.output, 0),
      elements: graph.elements.length,
      lanes,
      pools: graph.pools?.length ?? 0,
      semanticErrors: errors.length,
      layoutIssues: check ? check.issues.length : -1,
    });
    const { lastUsage, sessionTokens } = useAppStore.getState();
    console.log(
      JSON.stringify({
        id,
        vague: !!vague,
        ms,
        lastUsageTotal: lastUsage?.total ?? null,
        sessionTokens,
        elements: graph.elements.length,
        lanes,
        pools: graph.pools?.length ?? 0,
        language: descriptionLanguage(graph.description),
      }),
    );

    // Structural invariants hold for every prompt, vague or not.
    expect(errors.map((i) => i.message)).toEqual([]);
    expect(layout.ok, layout.ok ? '' : layout.error).toBe(true);
    expect(check?.issues ?? []).toEqual([]);

    if (!want) return;
    const boundaries = graph.elements.filter((e) => e.type === 'bpmn:BoundaryEvent');
    expect(graph.elements.length).toBeGreaterThanOrEqual(want.minElements);
    if (want.minLanes) expect(lanes).toBeGreaterThanOrEqual(want.minLanes);
    if (want.minPools) expect(graph.pools?.length ?? 0).toBeGreaterThanOrEqual(want.minPools);
    for (const type of want.types ?? []) {
      expect(graph.elements.map((e) => e.type)).toContain(type);
    }
    if (want.timerBoundary) expect(boundaries.some((e) => e.eventDefinition === 'timer')).toBe(true);
    if (want.errorBoundary) expect(boundaries.some((e) => e.eventDefinition === 'error')).toBe(true);
  });
});

// ---- precision and compliance scenarios ------------------------------------

// Fails at load on a malformed scenario, with or without a key.
const bases = loadBases(basesJson);
const scenarios = validateScenarios(scenariosJson, bases);

// The same routing the app uses for an edit: question check, ops plan, full-graph fallback, repair.
const liveEdit: EditFn = async (graph, prompt) => {
  const ctx: SubmitContext = {
    modeler: {} as BpmnModeler,
    signal: new AbortController().signal,
    model: model ?? getAdapter(provider).defaultModel,
    onProgress: () => {},
    holdStatus: () => {},
    releaseStatus: () => {},
    requestConfirmation: async () => true,
    updateMessages: () => {},
    notify: () => {},
  };
  // Per step: transport calls in order, usage of every model call, and the diagnostics it logged.
  routeTrace.calls.length = 0;
  const { usages, stop: stopUsage } = watchUsage();
  const diagnostics: DiagnosticEntry[] = [];
  const stopDiagnostics = subscribeDiagnostics(() => {
    const all = getDiagnostics();
    diagnostics.push(all[all.length - 1]);
  });
  const stats = (outcome: 'answer' | 'clarify' | 'graph') =>
    deriveStats({
      sequence: routeTrace.calls.filter((name) => (ROUTE_CALLS as readonly string[]).includes(name)),
      outcome,
      usages,
      diagnostics,
    });
  try {
    const outcome = await runModel(ctx, { prompt, image: null, baseGraph: graph });
    if (outcome.kind === 'answer') return { graph, via: 'answer', stats: stats('answer') };
    // A question back is a model choice, not a transport failure: score the unchanged graph.
    if (outcome.kind === 'clarify') return { graph, via: 'clarify', stats: stats('clarify') };
    if (outcome.kind === 'graph') {
      return {
        graph: normalizeRichGraph(outcome.graph).graph,
        via: 'graph',
        stats: stats('graph'),
      };
    }
    throw new Error(`unexpected model outcome: ${outcome.kind}`);
  } finally {
    stopUsage();
    stopDiagnostics();
  }
};

// Metric misses are reported in eval/results, not failed: this measures a model, it does not gate it.
// Only a provider or transport error fails a scenario.
describe.skipIf(!key)('live precision', () => {
  const results: ScenarioResult[] = [];

  afterAll(() => {
    if (results.length) writeResults('', (head) => renderResults(head, results));
  });

  it.each(scenarios)('$id', async (scenario) => {
    configureStore();
    const out = await runScenario(scenario, bases[scenario.locale], liveEdit);
    results.push(out);
    expect(out.error, 'provider or transport failure').toBeUndefined();
  });
});

// No key: load every scenario, render its base and score it against an untouched graph.
describe.skipIf(!!key)('precision scenarios (dry run, no key)', () => {
  it.each(scenarios)('$id', async (scenario) => {
    const base = bases[scenario.locale];
    expect(() => graphToXml(richGraphToRenderGraph(base))).not.toThrow();
    const out = await runScenario(scenario, base, async (graph) => ({
      graph: structuredClone(graph),
      via: 'graph',
    }));
    expect(out.error).toBeUndefined();
    expect(out.steps).toHaveLength(scenario.steps.length);
    for (const step of out.steps) expect(step.metrics?.precision.touched).toBe(0);
    expect(renderResults({ provider, model: 'dry-run', date: 'dry' }, [out])).toContain(scenario.id);
  });
});

// ---- forms -----------------------------------------------------------------

// Fails at load on a malformed case, with or without a key.
const formCases = validateFormsCases(formsJson, bases);

const promptHash = createHash('sha1').update(FORMS_SYSTEM_PROMPT).digest('hex').slice(0, 8);

interface RawRecord {
  caseId: string;
  calls: CollectCall[];
  usages: UsageTotals[];
  ms: number;
  diagnostics?: unknown[];
  error?: string;
}

// Runs one case through the app's own generateForms and scores it. The calls and usages come from the
// live provider, or from a recorded run when `routeTrace.replay` is set.
async function runFormsCase(
  c: (typeof formCases)[number],
  recorded?: RawRecord,
): Promise<{ row: FormsRow; raw: RawRecord }> {
  const graph = caseGraph(c, bases);
  routeTrace.collect.length = 0;
  routeTrace.replay = recorded ? [...recorded.calls] : null;
  const { usages, stop } = watchUsage();
  const started = Date.now();
  let proposal: Awaited<ReturnType<typeof generateForms>> | undefined;
  let error: unknown;
  try {
    proposal = await generateForms(graph, { model, lang: c.lang ?? c.locale });
  } catch (e) {
    error = e;
  } finally {
    stop();
    routeTrace.replay = null;
  }
  const ms = recorded ? recorded.ms : Date.now() - started;
  const ctx = proposal?.context ?? buildFormContext(graph, { lang: c.lang ?? c.locale });
  // A model that gives no usable form at all is a metric (coverage 0); anything else is a failure.
  const noUsableForm = error instanceof FormGenerationError;
  const failure = error && !noUsableForm ? String(error instanceof Error ? error.message : error) : undefined;
  const calls = [...routeTrace.collect];
  const spent = recorded ? recorded.usages : usages;
  const score = scoreCase(c, {
    ctx,
    forms: proposal?.results.map((r) => r.merge.spec) ?? [],
    variables: proposal?.variables ?? [],
    issues: proposal?.issues ?? [],
    diagnostics: proposal?.diagnostics ?? [],
    failed: proposal?.failed.length ?? ctx.taskIds.length,
    calls,
    usages: spent,
    ms,
    error: failure,
  });
  return {
    row: { ...score, ms },
    raw: {
      caseId: c.id,
      calls,
      usages: spent,
      ms,
      diagnostics: proposal?.diagnostics,
      error: failure,
    },
  };
}

// Metric misses are reported in eval/results, not failed: this measures a model, it does not gate it.
// Only a provider or transport error fails a case.
describe.skipIf(!key)('live forms', () => {
  const rows: FormsRow[] = [];
  const raws: RawRecord[] = [];
  const report = resultPath('-forms', 'md', true);

  afterAll(() => {
    if (!rows.length) return;
    writeFileSync(
      report,
      renderForms(
        {
          provider,
          model: model ?? getAdapter(provider).defaultModel,
          date: new Date().toISOString().slice(0, 10),
          promptHash,
          tag,
        },
        rows,
      ),
    );
    console.log(`eval results: ${report}`);
    // The raw replies, so a code change can be re-scored without a model call (LIVE_EVAL_REPLAY).
    const rawFile = report.replace(/\.md$/, '-raw.jsonl');
    writeFileSync(rawFile, raws.map((r) => JSON.stringify(r)).join('\n') + '\n');
    console.log(`eval raw replies: ${rawFile}`);
  });

  it.each(formCases)('$id', async (c) => {
    configureStore();
    const { row, raw } = await runFormsCase(c);
    rows.push(row);
    raws.push(raw);
    console.log(
      JSON.stringify({
        id: c.id,
        ms: row.ms,
        forms: `${row.formed}/${row.tasks}`,
        strictFirst: `${row.strictFirst}/${row.firstCalls}`,
        classes: row.classes,
        retries: row.retries,
      }),
    );
    expect(row.error, 'provider or transport failure').toBeUndefined();
  });
});

// Replay: score recorded replies with the current code, no key and no model call. LIVE_EVAL_REPLAY is a
// comma-separated list of `*-forms-raw.jsonl` files from `live forms` runs; every file counts as one run.
const replayFiles = (process.env.LIVE_EVAL_REPLAY ?? '')
  .split(',')
  .map((f) => f.trim())
  .filter(Boolean);

describe.skipIf(replayFiles.length === 0)('forms replay', () => {
  const rows: FormsRow[] = [];

  afterAll(() => {
    if (!rows.length) return;
    const file = resultPath('-forms-replay', 'md', true);
    writeFileSync(
      file,
      renderForms({ provider, model: 'replay', date: new Date().toISOString().slice(0, 10), promptHash, tag }, rows),
    );
    console.log(`eval results: ${file}`);
  });

  const runs = replayFiles.flatMap((file, index) =>
    readFileSync(file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => ({ run: index + 1, record: JSON.parse(line) as RawRecord }))
      // A case that died on a provider or network error has no reply to replay: it is left out.
      .filter(({ record }) => !record.error),
  );

  it.each(runs.map((r) => ({ name: `${r.record.caseId} #${r.run}`, ...r })))('$name', async ({ run, record }) => {
    const c = formCases.find((x) => x.id === record.caseId);
    expect(c, `case ${record.caseId} is not in forms.json`).toBeDefined();
    configureStore();
    const { row } = await runFormsCase(c!, record);
    rows.push({ ...row, id: `${row.id} #${run}` });
    expect(row.error).toBeUndefined();
  });
});

// No key: load every case, build its context and score it against an empty run.
describe.skipIf(!!key)('forms cases (dry run, no key)', () => {
  it.each(formCases)('$id', (c) => {
    const ctx = buildFormContext(caseGraph(c, bases), { lang: c.lang ?? c.locale });
    const score = scoreCase(c, {
      ctx,
      forms: [],
      variables: [],
      issues: [],
      diagnostics: [],
      failed: 0,
      calls: [],
      usages: [],
      ms: 0,
    });
    expect(score.tasks).toBe(ctx.taskIds.length);
    expect(score.formed).toBe(0);
    expect(renderForms({ provider, model: 'dry-run', date: 'dry' }, [{ ...score, ms: 0 }])).toContain(c.id);
  });
});
