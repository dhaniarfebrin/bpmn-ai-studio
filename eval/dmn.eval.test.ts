import { createHash } from 'node:crypto';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import basesJson from './bases.json';
import dmnJson from './dmn.json';
import routingJson from './routing.json';
import {
  buildBaseXml,
  renderChains,
  renderDmn,
  renderRouting,
  scoreChain,
  scoreDmn,
  selectionIds,
  validateDmnCases,
  type ChainRow,
  type ChainView,
  type DmnRow,
  type DmnView,
  type RouteRow,
  type RoutingCase,
} from './dmn';
import { loadBases } from './precision';
import { appendRaw, healthOf, resultBase, runDate, runTag, watchHealth, writeReport } from './runLog';
import type { Reply } from './runLog';
import { changeDecisionsOutcome, runModel } from '@/features/chat/submit/runModel';
import type { SubmitContext } from '@/features/chat/submit/types';
import { getDiagnostics, subscribeDiagnostics } from '@/lib/diagnostics';
import { parseDmn } from '@/lib/dmn/dmnModdle';
import { projectDmn, type DmnProjection } from '@/lib/dmn/dmnProject';
import { dmnSystemPrompt } from '@/lib/dmn/dmnSkill';
import { changeDecisions, DmnChangeError } from '@/lib/dmn/dmnTransport';
import { validateDmn } from '@/lib/dmn/dmnValidate';
import { routeModelRequest } from '@/lib/llmTransport';
import { getAdapter } from '@/lib/providers';
import type { ProviderId } from '@/lib/providers';
import { shouldRoute } from '@/lib/routing/routeRequest';
import { useAppStore } from '@/store/useAppStore';

// Live DMN evaluation: the decision change call, the router, and the "both" chain. Opt-in like the other suites: no key,
// no live run. Metric misses are reported in eval/results, not failed; only a provider or transport error fails a case.

const streamTap = vi.hoisted(() => ({ replies: [] as Reply[] }));
vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ai')>();
  const { tapStreamText: tap } = await import('./runLog');
  return { ...actual, streamText: tap(actual.streamText, streamTap.replies) };
});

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

// Fails at load on a malformed case, with or without a key.
const { bases, cases, chains } = validateDmnCases(dmnJson);
const graphs = loadBases(basesJson);
const routingCases = routingJson.cases as RoutingCase[];

const promptHash = createHash('sha1').update(dmnSystemPrompt('none')).digest('hex').slice(0, 8);

function openRun(suffix: string) {
  const name = model ?? getAdapter(provider).defaultModel;
  const base = resultBase(name, suffix);
  const head = { provider, model: name, date: runDate, tag: runTag || undefined };
  const health = watchHealth();
  const first = streamTap.replies.length;
  return {
    base,
    head,
    first,
    finish(render: (head: typeof head, health: ReturnType<typeof healthOf>) => string) {
      health.stop();
      const file = writeReport(base, render(head, healthOf(health.counts, streamTap.replies.slice(first))));
      console.log(`eval results: ${file}`);
    },
  };
}

const ctx = (): SubmitContext => ({
  modeler: {} as BpmnModeler,
  signal: new AbortController().signal,
  model: model ?? getAdapter(provider).defaultModel,
  onProgress: () => {},
  holdStatus: () => {},
  releaseStatus: () => {},
  requestConfirmation: async () => true,
  updateMessages: () => {},
  notify: () => {},
});

// The diagnostics the app logs while a case runs, so the first reply's fate is read from what the code did.
function watchDiagnostics() {
  const seen: { message: string; detail?: string }[] = [];
  const stop = subscribeDiagnostics(() => {
    const entry = getDiagnostics().at(-1);
    if (entry) seen.push({ message: entry.message, detail: entry.detail });
  });
  return { seen, stop };
}

async function projectionOf(xml: string, target: 'none' | 'c7' | 'c8') {
  const { definitions } = await parseDmn(xml, target);
  return { projection: projectDmn(definitions, target), issues: validateDmn(definitions, target) };
}

async function runCase(c: (typeof cases)[number]): Promise<{ view: DmnView; raw: unknown }> {
  const baseXml = c.base ? await buildBaseXml(bases[c.base]) : null;
  const selection = c.selection && baseXml ? selectionIds((await projectionOf(baseXml, c.target)).projection, c.selection) : [];
  const first = streamTap.replies.length;
  const watch = watchDiagnostics();
  const started = Date.now();
  let view: DmnView = { kind: 'error', summary: '', after: null, issues: [], schemaRetry: false, correction: false, correctionApply: false, correctionFeel: false, correctionRanking: false, repairs: 0, calls: 0, ms: 0 };
  try {
    const result = await changeDecisions({ xml: baseXml, target: c.target, request: c.request, selection, name: 'Decisions', model });
    let after: DmnProjection | null = null;
    let issues: DmnView['issues'] = [];
    if (result.kind === 'applied') ({ projection: after, issues } = await projectionOf(result.xml, c.target));
    view = {
      ...view,
      kind: result.kind,
      summary: result.kind === 'applied' ? result.summary : result.kind === 'clarify' ? `${result.question} ${result.summary}` : `${result.reason} ${result.summary}`,
      after,
      issues,
      repairs: result.kind === 'applied' ? result.repairs.length : 0,
    };
  } catch (error) {
    if (!(error instanceof DmnChangeError) && !(error instanceof Error && /^[A-Z]/.test(error.message))) throw error;
    view = { ...view, kind: 'error', error: error.message };
  } finally {
    watch.stop();
  }
  const correction = watch.seen.find((entry) => entry.message === 'DMN correction');
  view = {
    ...view,
    schemaRetry: watch.seen.some((entry) => entry.message === 'DMN schema retry'),
    correction: Boolean(correction),
    correctionApply: /: op \d+ \(/.test(correction?.detail ?? ''),
    correctionFeel: /feel-syntax/.test(correction?.detail ?? ''),
    correctionRanking: /hit-policy-no-output-values/.test(correction?.detail ?? ''),
    calls: streamTap.replies.length - first,
    ms: Date.now() - started,
  };
  return { view, raw: { id: c.id, replies: streamTap.replies.slice(first), diagnostics: watch.seen, summary: view.summary } };
}

describe.skipIf(!key)('live dmn', () => {
  const rows: DmnRow[] = [];
  let run: ReturnType<typeof openRun>;

  beforeAll(() => {
    run = openRun('-dmn');
  });

  afterAll(() => {
    if (rows.length) run.finish((head, health) => renderDmn({ ...head, promptHash }, rows, health));
  });

  it.each(cases)('$id', async (c) => {
    configureStore();
    const { view, raw } = await runCase(c);
    const row = scoreDmn(c, view);
    rows.push(row);
    appendRaw(run.base, raw);
    console.log(JSON.stringify({ id: c.id, pass: row.pass, kind: row.kind, firstValid: row.firstValid, calls: row.calls, problems: row.problems }));
    expect(view.error, 'provider or transport failure').toBeUndefined();
  });
});

// ---- routing -----------------------------------------------------------------

// The gate as the app applies it for a prompt typed in an empty workspace with nothing selected.
const gateOpens = (prompt: string, workspaceOpen = false) =>
  shouldRoute({ prompt, workspaceOpen, selectionHasBrt: false, hasDecisions: workspaceOpen, questionShaped: false });

// A request to make something new reaches the router with no diagram; the rest with the leave request on the canvas.
const NEW_DIAGRAM = /^(create|buat)\b/i;

describe.skipIf(!key)('live routing', () => {
  const rows: RouteRow[] = [];
  let run: ReturnType<typeof openRun>;

  beforeAll(() => {
    run = openRun('-routing');
  });

  afterAll(() => {
    // Prompts the gate keeps away from the router are scored too: they are the gate's true negatives.
    for (const c of routingCases) {
      if (rows.some((row) => row.id === c.id)) continue;
      rows.push({ id: c.id, gate: c.gate, hit: gateOpens(c.prompt, c.workspace), expected: c.kind, got: null, named: 0, pass: null });
    }
    run.finish((head) => renderRouting(head, rows));
  });

  it.each(routingCases.filter((c) => gateOpens(c.prompt, c.workspace)))('$id', async (c) => {
    configureStore();
    const first = streamTap.replies.length;
    const graph = NEW_DIAGRAM.test(c.prompt) ? null : graphs[c.id.startsWith('id-') ? 'id' : 'en'];
    const route = await routeModelRequest(c.prompt, graph, { workspaceOpen: !!c.workspace, decisionNames: c.workspace ? ['Discount'] : [], selected: [] }, model);
    const got: RoutingCase['kind'] = route.intent === 'talk' ? 'talk' : route.kind;
    const row: RouteRow = { id: c.id, gate: c.gate, hit: true, expected: c.kind, got, named: route.decisions.length, pass: got === c.kind };
    rows.push(row);
    appendRaw(run.base, { id: c.id, replies: streamTap.replies.slice(first) });
    console.log(JSON.stringify(row));
  });
});

// ---- the "both" chain --------------------------------------------------------

// The second commit's request, as chainDecisions.ts words it.
const stepNames = (steps: { name: string }[]) => steps.map((step) => `"${step.name.replace(/"/g, "'")}"`).join('; ');

async function runChain(chain: (typeof chains)[number]): Promise<{ view: ChainView; raw: unknown }> {
  const first = streamTap.replies.length;
  const started = Date.now();
  const view: ChainView = { routed: 'none', steps: [], tasks: [], decisions: null, calls: 0, ms: 0 };
  const finish = () => {
    view.calls = streamTap.replies.length - first;
    view.ms = Date.now() - started;
    return { view, raw: { id: chain.id, replies: streamTap.replies.slice(first) } };
  };
  try {
    // Commit 1: the router and the diagram, with the decisions named as a hint.
    const outcome = await runModel(ctx(), { prompt: chain.request, image: null, baseGraph: null });
    if (outcome.kind !== 'graph') {
      view.routed = outcome.kind;
      return finish();
    }
    const steps = outcome.chain ?? [];
    view.routed = steps.length > 0 ? 'both' : 'bpmn';
    view.steps = steps.map((step) => step.name);
    view.tasks = outcome.graph.elements.filter((element) => element.type === 'bpmn:BusinessRuleTask').map((element) => element.name ?? '');
    if (steps.length === 0) return finish();
    // Commit 2: one decision call for the named decisions.
    const second = await changeDecisionsOutcome(ctx(), {
      prompt: `Write these decisions as decision tables: ${stepNames(steps)}.\n\n${chain.request}`,
      history: [],
      decisions: { xml: null, target: 'none', workspaceOpen: false, selectedIds: [], selectedLabels: [], names: [], usedBy: {}, variables: [], diagramName: 'Decisions' },
      steps,
      withSelection: false,
    });
    if (second.kind !== 'decisions') {
      view.second = second.kind;
      return finish();
    }
    const { projection } = await projectionOf(second.result.xml, 'none');
    view.decisions = projection.decisions.map((decision) => ({
      name: decision.name ?? '',
      cells: [...(decision.table?.rules.flatMap((rule) => [...rule.when, ...rule.then]) ?? []), ...(decision.literal ? [decision.literal.text] : [])],
    }));
  } catch (error) {
    view.error = error instanceof Error ? error.message : String(error);
  }
  return finish();
}

describe.skipIf(!key)('live both', () => {
  const rows: ChainRow[] = [];
  let run: ReturnType<typeof openRun>;

  beforeAll(() => {
    run = openRun('-both');
  });

  afterAll(() => {
    if (rows.length) run.finish((head) => renderChains(head, rows));
  });

  it.each(chains)('$id', async (chain) => {
    configureStore();
    const { view, raw } = await runChain(chain);
    const row = scoreChain(chain, view);
    rows.push(row);
    appendRaw(run.base, { ...(raw as object), view });
    console.log(JSON.stringify({ id: chain.id, pass: row.pass, routed: view.routed, steps: view.steps, tasks: view.tasks, calls: row.calls, problems: row.problems }));
    expect(view.error, 'provider or transport failure').toBeUndefined();
  });
});

// ---- no key: load and score against nothing -----------------------------------

describe.skipIf(!!key)('dmn cases (dry run, no key)', () => {
  it.each(cases)('$id', async (c) => {
    const baseXml = c.base ? await buildBaseXml(bases[c.base]) : null;
    if (baseXml) selectionIds((await projectionOf(baseXml, c.target)).projection, c.selection);
    const row = scoreDmn(c, { kind: 'error', summary: '', after: null, issues: [], schemaRetry: false, correction: false, correctionApply: false, correctionFeel: false, repairs: 0, calls: 0, ms: 0, error: 'dry run' });
    expect(row.pass).toBe(false);
    expect(renderDmn({ provider, model: 'dry-run', date: 'dry' }, [row])).toContain(c.id);
  });

  it.each(chains)('$id', (chain) => {
    const row = scoreChain(chain, { routed: 'none', steps: [], tasks: [], decisions: null, calls: 0, ms: 0 });
    expect(row.pass).toBe(false);
    expect(renderChains({ provider, model: 'dry-run', date: 'dry' }, [row])).toContain(chain.id);
  });

  it('renders the routing report from the gate alone', () => {
    const rows: RouteRow[] = routingCases.map((c) => ({ id: c.id, gate: c.gate, hit: gateOpens(c.prompt, c.workspace), expected: c.kind, got: null, named: 0, pass: null }));
    expect(renderRouting({ provider, model: 'dry-run', date: 'dry' }, rows)).toContain('gate: precision');
  });
});

// The base of every shipped case applies and projects, with or without a key.
describe('dmn eval bases', () => {
  it.each(Object.entries(bases))('%s', async (_name, base) => {
    const xml = await buildBaseXml(base);
    const { projection, issues } = await projectionOf(xml, base.target);
    expect(projection.decisions.length).toBeGreaterThan(0);
    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([]);
  });
});
