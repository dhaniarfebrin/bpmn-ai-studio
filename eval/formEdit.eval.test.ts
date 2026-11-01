import { createHash } from 'node:crypto';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import basesJson from './bases.json';
import formEditJson from './formEdit.json';
import routingJson from './routing.json';
import {
  buildForms,
  editSummary,
  formRoutingSummary,
  labelsLang,
  leaksOf,
  prepare,
  renderEdit,
  renderFormRouting,
  renderRest,
  scoreAnswer,
  scoreCreate,
  scoreEdit,
  taskIdOf,
  validateFormEditData,
  validateFormRouting,
  type AnswerRow,
  type CreateRow,
  type CreateView,
  type EditRow,
  type EditView,
  type FormEditCase,
  type FormRouteRow,
  type FormRoutingCase,
} from './formEdit';
import { loadBases, type Locale } from './precision';
import { appendRaw, healthOf, resultBase, runDate, runTag, watchHealth, writeReport } from './runLog';
import type { Reply } from './runLog';
import { runModel } from '@/features/chat/submit/runModel';
import type { ChatScreen, SubmitContext } from '@/features/chat/submit/types';
import { setCurrentLocale } from '@/i18n';
import { getDiagnostics, subscribeDiagnostics } from '@/lib/diagnostics';
import { buildFormContext } from '@/lib/forms/formContext';
import { FormChangeError } from '@/lib/forms/formEditError';
import { FORM_EDIT_PROMPT } from '@/lib/forms/formEditSkill';
import { changeForms } from '@/lib/forms/formEditTransport';
import { generateForms } from '@/lib/forms/formTransport';
import { routeModelRequest, type RouteContext } from '@/lib/llmTransport';
import { getAdapter } from '@/lib/providers';
import type { ProviderId } from '@/lib/providers';
import { formSignals } from '@/lib/routing/formSignals';
import { shouldRoute } from '@/lib/routing/routeRequest';
import { resolveSelection } from '@/lib/selectionContext';
import { useAppStore } from '@/store/useAppStore';

// Live evaluation of chat edits to forms: the router for form requests, the form change call, the create path and one
// answer. Opt-in like the other suites: no key, no live run. Metric misses are reported in eval/results, not failed;
// only a provider or transport error fails a case. Without a key the same scoring runs on canned replies.

const streamTap = vi.hoisted(() => ({ replies: [] as Reply[] }));
vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ai')>();
  const { tapStreamText: tap } = await import('./runLog');
  return { ...actual, streamText: tap(actual.streamText, streamTap.replies) };
});

// The change call's own model calls, counted in order. `reply` answers the next calls instead of the provider: the
// key-free tests use it to run the real transport on a canned reply.
const change = vi.hoisted(() => ({ calls: 0, reply: null as string | null }));
vi.mock('@/lib/llmTransport', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/llmTransport')>();
  return {
    ...actual,
    collectStream: (...args: Parameters<typeof actual.collectStream>) => {
      change.calls += 1;
      if (change.reply !== null) return Promise.resolve({ text: change.reply, finishReason: 'stop' as const });
      return actual.collectStream(...args);
    },
  };
});

const key = process.env.LIVE_EVAL_KEY;
const provider = (process.env.LIVE_EVAL_PROVIDER || 'deepseek') as ProviderId;
const model = process.env.LIVE_EVAL_MODEL || undefined;
const modelName = () => model ?? getAdapter(provider).defaultModel;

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

// Fails at load on a malformed dataset, with or without a key.
const graphs = loadBases(basesJson);
const data = validateFormEditData(formEditJson, graphs);
const routingCases = routingJson.cases as FormRoutingCase[];
const formCases = validateFormRouting(routingCases, graphs, data);

// Earlier DMN and diagram prompts nearest to forms (talk, two that read like rules, a "both", a FEEL one): the router
// prompt changed for forms, so these must not move. Scored against eval/results/*final-routing.md.
const REGRESSION = ['en-question-dmn', 'en-explain-rules', 'en-policy-band', 'id-gateway-amount', 'en-both', 'en-feel'];
const regressionCases = REGRESSION.map((id) => {
  const found = routingCases.find((c) => c.id === id);
  if (!found) throw new Error(`regression prompt ${id} is not in routing.json`);
  return found;
});

const promptHash = createHash('sha1').update(FORM_EDIT_PROMPT).digest('hex').slice(0, 8);
const localeOf = (id: string): Locale => (id.startsWith('id-') ? 'id' : 'en');
const userTaskNames = (locale: Locale) => graphs[locale].elements.filter((e) => e.type === 'bpmn:UserTask').map((e) => e.name ?? '');

function openRun(suffix: string) {
  const base = resultBase(modelName(), suffix);
  const head = { provider, model: modelName(), date: runDate, tag: runTag || undefined };
  const health = watchHealth();
  const first = streamTap.replies.length;
  return {
    base,
    head,
    finish(render: (header: typeof head, counts: ReturnType<typeof healthOf>) => string) {
      health.stop();
      const file = writeReport(base, render(head, healthOf(health.counts, streamTap.replies.slice(first))));
      console.log(`eval results: ${file}`);
    },
  };
}

const ctx = (): SubmitContext => ({
  modeler: {} as BpmnModeler,
  signal: new AbortController().signal,
  model: modelName(),
  onProgress: () => {},
  holdStatus: () => {},
  releaseStatus: () => {},
  requestConfirmation: async () => true,
  updateMessages: () => {},
  notify: () => {},
});

// The gate as the app applies it: the code pre-check of runModel, with the state a case describes.
const appGate = (c: FormRoutingCase, userTaskSelected = Boolean(c.form?.selectedTask)) =>
  shouldRoute({
    prompt: c.prompt,
    workspaceOpen: Boolean(c.workspace),
    selectionHasBrt: false,
    hasDecisions: false,
    questionShaped: false,
    formWorkspaceOpen: Boolean(c.form?.workspace),
    formFieldsSelected: (c.form?.fields?.length ?? 0) > 0,
    formSignal: formSignals(c.prompt, { userTaskSelected }).hit,
  });

// ---- form change cases ---------------------------------------------------------

function watchDiagnostics() {
  const seen: { message: string; detail?: string }[] = [];
  const stop = subscribeDiagnostics(() => {
    const entry = getDiagnostics().at(-1);
    if (entry) seen.push({ message: entry.message, detail: entry.detail });
  });
  return { seen, stop };
}

const EMPTY_VIEW: EditView = { kind: 'error', text: '', after: {}, changes: [], touchedProtected: [], schemaRetry: false, correction: false, calls: 0, ms: 0 };

async function runEdit(c: FormEditCase): Promise<{ view: EditView; raw: unknown }> {
  const graph = graphs[c.locale];
  const forms = buildForms(data, c.locale, graph);
  const { targets, selection, focusTaskId } = prepare(c, graph, forms);
  const taskNames = Object.fromEntries(graph.elements.filter((e) => e.type === 'bpmn:UserTask').map((e) => [e.id, e.name ?? '']));
  const nameOf = (taskId: string) => taskNames[taskId] ?? taskId;
  const firstReply = streamTap.replies.length;
  const firstCall = change.calls;
  const watch = watchDiagnostics();
  const started = Date.now();
  let view: EditView = { ...EMPTY_VIEW };
  try {
    const result = await changeForms({
      targets,
      taskNames,
      request: c.request,
      selection,
      focusTaskId,
      ctx: buildFormContext(graph),
      otherForms: Object.values(forms).filter((form) => !targets.some((target) => target.taskId === form.taskId)),
      model,
    });
    const after: EditView['after'] = Object.fromEntries(targets.map((target) => [target.task, target.form]));
    if (result.kind === 'applied') {
      for (const form of result.forms) after[nameOf(form.taskId)] = form;
      view = {
        ...view,
        kind: 'applied',
        text: result.summary,
        after,
        changes: result.changes.map((x) => ({ ...x, task: nameOf(x.taskId) })),
        touchedProtected: result.touchedProtected.map((x) => ({ ...x, task: nameOf(x.taskId) })),
        unsupportedNote: result.unsupported,
      };
    } else if (result.kind === 'clarify') {
      view = { ...view, kind: 'clarify', text: `${result.question} ${result.summary}`, after };
    } else {
      view = { ...view, kind: 'unsupported', text: `${result.reason} ${result.summary}`, after };
    }
  } catch (error) {
    if (!(error instanceof FormChangeError) && !(error instanceof Error && /^[A-Z]/.test(error.message))) throw error;
    view = { ...view, kind: 'error', error: error.message };
  } finally {
    watch.stop();
  }
  view = {
    ...view,
    schemaRetry: watch.seen.some((entry) => entry.message === 'Form change schema retry'),
    correction: watch.seen.some((entry) => entry.message === 'Form change correction'),
    calls: change.calls - firstCall,
    ms: Date.now() - started,
  };
  return { view, raw: { id: c.id, replies: streamTap.replies.slice(firstReply), diagnostics: watch.seen, text: view.text } };
}

describe.skipIf(!key)('live form change', () => {
  const rows: EditRow[] = [];
  let run: ReturnType<typeof openRun>;

  beforeAll(() => {
    run = openRun('-formedit');
  });

  afterAll(() => {
    if (rows.length) run.finish((head, health) => renderEdit({ ...head, promptHash }, rows, health));
  });

  it.each(data.cases)('$id', async (c) => {
    configureStore();
    setCurrentLocale(c.locale);
    const { view, raw } = await runEdit(c);
    const row = scoreEdit(c, view);
    rows.push(row);
    appendRaw(run.base, raw);
    console.log(JSON.stringify({ id: c.id, pass: row.pass, kind: row.kind, firstValid: row.firstValid, calls: row.calls, problems: row.problems }));
    expect(view.error, 'provider or transport failure').toBeUndefined();
  });
});

// ---- router --------------------------------------------------------------------

type RouteOpts = Parameters<typeof routeModelRequest>[4];

async function routeCase(c: FormRoutingCase, regression: boolean): Promise<{ row: FormRouteRow; raw: unknown }> {
  const locale = localeOf(c.id);
  const graph = regression && /^(create|buat)\b/i.test(c.prompt) ? null : graphs[locale];
  const form = c.form;
  // What runModel sends for a form request: the form workspace, every User Task with its form state, picked labels.
  const context: RouteContext = {
    workspaceOpen: regression ? Boolean(c.workspace) : false,
    decisionNames: regression && c.workspace ? ['Discount'] : [],
    selected: form?.fields ?? [],
    formWorkspace: { open: Boolean(form?.workspace), task: form?.workspace },
    userTasks: graph ? userTaskNames(locale).map((name) => ({ name, form: form?.hasForm?.includes(name) ? ('form' as const) : ('no form' as const) })) : [],
  };
  const opts: RouteOpts = form?.selectedTask && graph ? { selection: resolveSelection([{ id: taskIdOf(graph, form.selectedTask), type: 'bpmn:UserTask' }], graph, true) } : undefined;
  const first = streamTap.replies.length;
  const route = await routeModelRequest(c.prompt, graph, context, model, opts);
  const got: FormRouteRow['got'] = route.intent === 'talk' ? 'talk' : route.kind;
  const names = route.form?.tasks.map((task) => task.toLowerCase()) ?? [];
  const detail =
    c.kind === 'form' && got === 'form' && form
      ? route.form !== undefined &&
        route.form.action === form.action &&
        (form.all === undefined || route.form.all === form.all) &&
        (form.tasks ?? []).every((task) => names.some((name) => name.includes(task.toLowerCase()) || task.toLowerCase().includes(name)))
      : null;
  const row: FormRouteRow = { id: c.id, expected: c.kind, got, detail, regression, pass: got === c.kind };
  return { row, raw: { id: c.id, route, replies: streamTap.replies.slice(first) } };
}

describe.skipIf(!key)('live form routing', () => {
  const rows: FormRouteRow[] = [];
  let run: ReturnType<typeof openRun>;

  beforeAll(() => {
    run = openRun('-formrouting');
  });

  afterAll(() => {
    if (rows.length) run.finish((head) => renderFormRouting(head, rows));
  });

  it.each([...formCases.map((c) => ({ c, regression: false })), ...regressionCases.map((c) => ({ c, regression: true }))])('$c.id', async ({ c, regression }) => {
    configureStore();
    const { row, raw } = await routeCase(c, regression);
    rows.push(row);
    appendRaw(run.base, raw);
    console.log(JSON.stringify(row));
  });
});

// ---- create from the chat and the answer ----------------------------------------

function screenOf(locale: Locale, withForms: boolean): ChatScreen {
  const forms = withForms ? buildForms(data, locale, graphs[locale]) : {};
  return { diagramName: 'Untitled diagram', warnings: [], forms: { forms }, reviewIds: [] };
}

async function runCreate(c: (typeof data.create)[number]): Promise<{ view: CreateView; raw: unknown }> {
  const graph = graphs[c.locale];
  const first = streamTap.replies.length;
  const started = Date.now();
  const view: CreateView = { routed: 'none', targets: [], drafts: {}, failed: 0, calls: 0, ms: 0 };
  const names = Object.fromEntries(graph.elements.map((e) => [e.id, e.name ?? '']));
  try {
    // The app's own path: the pre-check, the router, the target resolution by code.
    const outcome = await runModel(ctx(), { prompt: c.request, image: null, baseGraph: graph, screen: screenOf(c.locale, false) });
    view.routed = outcome.kind;
    if (outcome.kind === 'forms-generate') {
      view.targets = outcome.taskIds.map((id) => names[id] ?? id);
      // Then what chatGenerateForms asks the generator for: the target tasks, the request, the UI language.
      const proposal = await generateForms(graph, { taskIds: outcome.taskIds, model, lang: c.lang, request: outcome.request, forms: {} });
      for (const result of proposal.results) view.drafts[names[result.taskId] ?? result.taskId] = result.merge.spec.fields.map((field) => field.label);
      view.failed = proposal.failed.length;
    }
  } catch (error) {
    view.error = error instanceof Error ? error.message : String(error);
  }
  view.calls = streamTap.replies.length - first;
  view.ms = Date.now() - started;
  return { view, raw: { id: c.id, view, replies: streamTap.replies.slice(first) } };
}

describe.skipIf(!key)('live form create and answer', () => {
  const creates: CreateRow[] = [];
  const answers: AnswerRow[] = [];
  let run: ReturnType<typeof openRun>;

  beforeAll(() => {
    run = openRun('-formchat');
  });

  afterAll(() => {
    if (creates.length || answers.length) run.finish((head) => renderRest(head, creates, answers));
  });

  it.each(data.create)('$id', async (c) => {
    configureStore();
    setCurrentLocale(c.lang);
    const { view, raw } = await runCreate(c);
    const row = scoreCreate(c, view);
    creates.push(row);
    appendRaw(run.base, raw);
    console.log(JSON.stringify({ id: c.id, pass: row.pass, routed: view.routed, targets: view.targets, calls: row.calls, problems: row.problems }));
  });

  it.each(data.answer)('$id', async (c) => {
    configureStore();
    // The English screen with an Indonesian user, as the guardrails context cases do.
    setCurrentLocale('en');
    const graph = graphs[c.locale];
    const taskId = taskIdOf(graph, c.task);
    const form = buildForms(data, c.locale, graph)[taskId]!;
    const fieldIds = c.fields.map((label) => form.fields.find((field) => field.label === label)!.id);
    const first = streamTap.replies.length;
    const started = Date.now();
    let row: AnswerRow;
    let text = '';
    try {
      const outcome = await runModel(ctx(), {
        prompt: c.prompt,
        image: null,
        baseGraph: graph,
        selection: resolveSelection([{ id: taskId, type: 'bpmn:UserTask' }], graph, true),
        screen: screenOf(c.locale, true),
        forms: { openTaskId: taskId, fieldIds, fieldLabels: c.fields },
      });
      text = outcome.kind === 'answer' ? outcome.text : '';
      row = scoreAnswer(c, outcome, streamTap.replies.length - first, Date.now() - started);
    } catch (error) {
      row = scoreAnswer(c, { kind: 'error' }, streamTap.replies.length - first, Date.now() - started, error instanceof Error ? error.message : String(error));
    }
    answers.push(row);
    appendRaw(run.base, { id: c.id, text, replies: streamTap.replies.slice(first) });
    console.log(JSON.stringify({ id: c.id, pass: row.pass, calls: row.calls, problems: row.problems }));
  });
});

// ---- no key: the pre-check, and the real transport on canned replies ----------------

describe('forms pre-check on eval/routing.json', () => {
  it.each(formCases)('$id opens the gate as the case says', (c) => {
    expect(appGate(c)).toBe(c.form!.gate);
  });

  // Prompts about the diagram or the decisions: no forms signal, so no router call that the forms cost. The seven
  // gateway prompts keep what the decisions pre-check did before.
  const plain = routingCases.filter((c) => !c.form && !c.gate && !/^(en|id)-gateway-/.test(c.id));

  it('makes no router call for a plain diagram prompt', () => {
    expect(plain.length).toBeGreaterThanOrEqual(15);
    expect(plain.filter((c) => appGate(c, false)).map((c) => c.id)).toEqual([]);
  });

  it('adds no router call for a plain diagram prompt with a User Task selected', () => {
    expect(plain.filter((c) => formSignals(c.prompt, { userTaskSelected: true }).hit).map((c) => c.id)).toEqual([]);
  });

  it('has the 12 form prompts and the 6 regression prompts', () => {
    expect(formCases).toHaveLength(12);
    expect(regressionCases).toHaveLength(6);
    expect(formCases.filter((c) => c.kind === 'form').length).toBeGreaterThanOrEqual(9);
    expect(formCases.some((c) => c.kind === 'talk')).toBe(true);
    expect(formCases.some((c) => c.kind === 'bpmn')).toBe(true);
  });
});

describe('form routing scoring', () => {
  it('counts precision and recall for form verdicts', () => {
    const rows: FormRouteRow[] = [
      { id: 'a', expected: 'form', got: 'form', detail: true, regression: false, pass: true },
      { id: 'b', expected: 'form', got: 'bpmn', detail: null, regression: false, pass: false },
      { id: 'c', expected: 'bpmn', got: 'form', detail: null, regression: false, pass: false },
      { id: 'd', expected: 'bpmn', got: 'bpmn', detail: null, regression: true, pass: true },
      { id: 'e', expected: 'talk', got: null, detail: null, regression: false, pass: null },
    ];
    const s = formRoutingSummary(rows);
    expect(s.form).toMatchObject({ tp: 1, fp: 1, fn: 1, precision: 0.5, recall: 0.5 });
    expect(s.plainSentToForm).toBe(1);
    expect(s.regression).toEqual({ pass: 1, of: 1 });
    expect(renderFormRouting({ provider: 'x', model: 'y', date: 'dry' }, rows)).toContain('precision 50%');
  });
});

describe('form change scoring', () => {
  it('leak check finds ids, ops, tags and variable names, not plain words', () => {
    expect(leaksOf('Comment is now required.')).toEqual([]);
    expect(leaksOf('Updated f3 with updateField')).toHaveLength(3);
    expect(leaksOf('see [FORM] and startDate')).toHaveLength(2);
  });

  it('knows the language of labels', () => {
    expect(labelsLang(['Nama karyawan', 'Tanggal mulai'])).toBe('id');
    expect(labelsLang(['Employee name', 'Start date'])).toBe('en');
  });
});

describe.skipIf(!!key)('form change cases (dry run, no key)', () => {
  // The real transport, the real apply and the real scoring, with the case's reference reply instead of a provider.
  it.each(data.cases)('$id passes with its reference reply', async (c) => {
    change.reply = JSON.stringify({ ops: c.reference.ops, summary: c.reference.summary });
    try {
      const { view } = await runEdit(c);
      const row = scoreEdit(c, view);
      expect(row.problems).toEqual([]);
      expect(row.firstValid).toBe(true);
      expect(view.calls).toBe(1);
      expect(renderEdit({ provider, model: 'dry-run', date: 'dry' }, [row])).toContain(c.id);
    } finally {
      change.reply = null;
    }
  });

  it('fails a reply that changes the wrong field, that shows an id, and a provider error', async () => {
    const c = data.cases.find((item) => item.id === 'en-require-selected')!;
    change.reply = JSON.stringify({ ops: [{ op: 'updateField', id: 'f2', required: true }], summary: 'Done: f2 is required.' });
    try {
      const row = scoreEdit(c, (await runEdit(c)).view);
      expect(row.pass).toBe(false);
      expect(row.problems.join(' ')).toMatch(/no field|changes|shows id/);
      expect(row.leaks).toHaveLength(1);
    } finally {
      change.reply = null;
    }
    expect(scoreEdit(c, { ...EMPTY_VIEW, error: 'boom' }).pass).toBe(false);
  });

  it('counts a schema retry and a correction against the first reply', async () => {
    const c = data.cases.find((item) => item.id === 'en-to-dropdown')!;
    // ops that do not apply (unknown alias): a correction turn runs, and the same reply fails it for good
    change.reply = JSON.stringify({ ops: [{ op: 'changeKind', id: 'f99', kind: 'select', options: ['A'] }], summary: 'x' });
    try {
      const { view } = await runEdit(c);
      expect(view.kind).toBe('error');
      expect(view.correction).toBe(true);
      expect(view.calls).toBe(2);
    } finally {
      change.reply = null;
    }
  });

  it('summarizes rows', () => {
    const s = editSummary([
      { id: 'a', kind: 'applied', pass: true, problems: [], firstValid: true, corrected: false, leaks: [], calls: 1, ms: 5 },
      { id: 'b', kind: 'applied', pass: false, problems: ['x'], firstValid: false, corrected: true, leaks: ['id f1'], calls: 2, ms: 9 },
    ]);
    expect(s).toMatchObject({ cases: 2, pass: 1, firstValid: 1, corrected: 1, leaks: 1, callsPerCase: 1.5 });
  });
});

describe('form create and answer scoring', () => {
  const create = data.create[1]!;

  it('passes a draft for every task in the language of the case', () => {
    const view: CreateView = { routed: 'forms-generate', targets: create.tasks, drafts: { 'Isi Form Cuti': ['Nama karyawan', 'Tanggal mulai'], 'Tinjau Pengajuan': ['Setujui pengajuan ini?', 'Catatan'] }, failed: 0, calls: 2, ms: 1 };
    expect(scoreCreate(create, view).problems).toEqual([]);
  });

  it('fails a wrong route, a missing task and labels in the wrong language', () => {
    expect(scoreCreate(create, { routed: 'forms-change', targets: [], drafts: {}, failed: 0, calls: 1, ms: 1 }).pass).toBe(false);
    const english: CreateView = { routed: 'forms-generate', targets: create.tasks, drafts: { 'Isi Form Cuti': ['Employee name', 'Start date'], 'Tinjau Pengajuan': ['Comment'] }, failed: 0, calls: 2, ms: 1 };
    expect(scoreCreate(create, english).problems.join(' ')).toContain('wanted id');
  });

  it('wants the fields listed and the picked one named as selected', () => {
    const c = data.answer[0]!;
    const good = 'Field: Nama karyawan, Tanggal mulai, Alasan cuti. Field yang dipilih: Alasan cuti.';
    expect(scoreAnswer(c, { kind: 'answer', text: good }, 2, 1).problems).toEqual([]);
    expect(scoreAnswer(c, { kind: 'answer', text: 'Nama karyawan, Tanggal mulai, Alasan cuti.' }, 2, 1).pass).toBe(false);
    expect(scoreAnswer(c, { kind: 'forms-change' }, 2, 1).pass).toBe(false);
  });
});

// The forms the cases start from are valid and every one resolves, with or without a key.
describe('form eval bases', () => {
  it.each(['en', 'id'] as const)('%s forms build against the base', (locale) => {
    const forms = buildForms(data, locale, graphs[locale]);
    expect(Object.keys(forms).length).toBeGreaterThanOrEqual(2);
    expect(Object.values(forms).some((form) => form.fields.some((field) => field.origin === 'user'))).toBe(true);
  });
});
