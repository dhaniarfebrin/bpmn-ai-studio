import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { afterAll, describe, expect, it, vi } from 'vitest';
import corpus from './corpus.json';
import basesJson from './bases.json';
import scenariosJson from './scenarios.json';
import { loadBases, renderResults, runScenario, validateScenarios } from './precision';
import type { EditFn, ScenarioResult } from './precision';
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
import type { ProviderId } from '@/lib/providers';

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

describe.skipIf(!key)('live corpus', () => {
  it.each(corpus as Entry[])('$id', async ({ id, prompt, vague, expect: want }) => {
    vi.stubGlobal('Worker', undefined); // autoLayoutXml runs inline
    configureStore();

    const started = Date.now();
    const raw = await analyzeRichGraph(prompt, model);
    const ms = Date.now() - started;
    const { graph } = normalizeRichGraph(raw);

    const errors = validateGraphSemantics(graph).filter((i) => i.severity === 'error');
    const base = graphToXml(richGraphToRenderGraph(graph));
    const layout = await autoLayoutXml(base);
    const check = layout.ok ? await validateLayoutXml(layout.xml) : null;

    const lanes = graph.lanes?.length ?? 0;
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
  const outcome = await runModel(ctx, { prompt, image: null, baseGraph: graph });
  if (outcome.kind === 'answer') return { graph, via: 'answer' };
  // A question back is a model choice, not a transport failure: score the unchanged graph.
  if (outcome.kind === 'clarify') return { graph, via: 'clarify' };
  if (outcome.kind === 'graph') return { graph: normalizeRichGraph(outcome.graph).graph, via: 'graph' };
  throw new Error(`unexpected model outcome: ${outcome.kind}`);
};

// Metric misses are reported in eval/results, not failed: this measures a model, it does not gate it.
// Only a provider or transport error fails a scenario.
describe.skipIf(!key)('live precision', () => {
  const results: ScenarioResult[] = [];

  afterAll(() => {
    if (!results.length) return;
    const date = new Date().toISOString().slice(0, 10);
    const name = model ?? getAdapter(provider).defaultModel;
    const dir = path.join(import.meta.dirname, 'results');
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${date}-${name.replace(/[^\w.-]+/g, '-')}.md`);
    writeFileSync(file, renderResults({ provider, model: name, date }, results));
    console.log(`precision results: ${file}`);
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
