import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DmnChangeError } from '@/lib/dmn/dmnChangeError';
import type { RichGraph } from '@/lib/richGraphSchema';
import { ROUTE_FALLBACK } from '@/lib/routing/routeRequest';

vi.mock('@/lib/llmTransport', () => ({
  analyzeRichGraph: vi.fn(),
  analyzeRichGraphFromImage: vi.fn(),
  determineIntent: vi.fn(),
  editRichGraph: vi.fn(),
  explainRichGraph: vi.fn(),
  proposeGraphOps: vi.fn(),
  repairRichGraph: vi.fn(),
  routeModelRequest: vi.fn(),
}));
vi.mock('@/lib/dmn/dmnTransport', () => ({ changeDecisions: vi.fn() }));
vi.mock('@/lib/forms/formEditTransport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/forms/formEditTransport')>()),
  changeForms: vi.fn(),
}));

import { changeDecisions } from '@/lib/dmn/dmnTransport';
import { changeForms, FormChangeError, type FormChangeResult } from '@/lib/forms/formEditTransport';
import { createFormSpec, type FormSpec } from '@/lib/forms/formSpec';
import { field } from '@/lib/forms/testUtils';
import { determineIntent, editRichGraph, explainRichGraph, proposeGraphOps, routeModelRequest } from '@/lib/llmTransport';
import { runModel } from './runModel';
import type { ChatDecisions, ChatForms, ChatScreen, SubmitContext } from './types';

const XML = readFileSync(path.resolve(__dirname, '../../../lib/fixtures/dmn/c7.dmn'), 'utf8');

function graph(): RichGraph {
  return {
    version: 1,
    description: 'Process',
    meta: { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', originalPrompt: '', editHistory: [] },
    process: { id: 'process_1', name: 'Process', kind: 'process' },
    elements: [
      { id: 'start', type: 'bpmn:StartEvent', name: 'Start' },
      { id: 'brt_1', type: 'bpmn:BusinessRuleTask', name: 'Check risk' },
      { id: 'brt_2', type: 'bpmn:BusinessRuleTask', name: 'Check limit' },
      { id: 'end', type: 'bpmn:EndEvent', name: 'End' },
    ],
    flows: [
      { id: 'flow_1', from: 'start', to: 'brt_1', kind: 'sequence' },
      { id: 'flow_2', from: 'brt_1', to: 'brt_2', kind: 'sequence' },
      { id: 'flow_3', from: 'brt_2', to: 'end', kind: 'sequence' },
    ],
  };
}

function context(controller = new AbortController()): SubmitContext {
  return {
    modeler: {} as BpmnModeler,
    signal: controller.signal,
    model: 'test-model',
    onProgress: () => {},
    holdStatus: () => {},
    releaseStatus: () => {},
    requestConfirmation: async () => true,
    updateMessages: () => {},
    notify: () => {},
  };
}

function decisions(over: Partial<ChatDecisions> = {}): ChatDecisions {
  return {
    xml: XML,
    target: 'c7',
    workspaceOpen: false,
    selectedIds: [],
    selectedLabels: [],
    names: ['Risk', 'Label'],
    usedBy: { Decision_risk: ['Check risk'] },
    variables: ['age', 'income'],
    diagramName: 'Loans',
    ...over,
  };
}

const route = (kind: 'bpmn' | 'dmn' | 'both', intent: 'talk' | 'modify' = 'modify') =>
  vi.mocked(routeModelRequest).mockResolvedValue({ intent, kind, decisions: [] });

const applied = {
  kind: 'applied' as const,
  xml: '<definitions/>',
  summary: 'Added the table.',
  created: [{ kind: 'decision' as const, id: 'newDecision', opIndex: 0 }],
  changed: { decisions: [], inputData: [], rules: [], inputs: [], outputs: [] },
  removed: [],
  issues: [],
  repairs: [],
  corrected: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(proposeGraphOps).mockResolvedValue({ needsFullGraph: true });
  vi.mocked(editRichGraph).mockResolvedValue(graph());
  vi.mocked(explainRichGraph).mockResolvedValue('An answer.');
  vi.mocked(changeDecisions).mockResolvedValue(applied);
});

describe('router gate', () => {
  it('makes no router call and no classifier call for a plain diagram edit', async () => {
    await runModel(context(), { prompt: 'add a task called Notify customer', image: null, baseGraph: graph(), decisions: decisions() });
    expect(routeModelRequest).not.toHaveBeenCalled();
    expect(determineIntent).not.toHaveBeenCalled();
    expect(changeDecisions).not.toHaveBeenCalled();
    expect(proposeGraphOps).toHaveBeenCalledTimes(1);
  });

  it('makes no router call for a plain diagram edit when the diagram has no decisions either', async () => {
    await runModel(context(), { prompt: 'add a task called Notify customer', image: null, baseGraph: graph() });
    expect(routeModelRequest).not.toHaveBeenCalled();
    expect(determineIntent).not.toHaveBeenCalled();
  });

  it('keeps the classifier for a plain question and makes no router call', async () => {
    vi.mocked(determineIntent).mockResolvedValue('talk');
    const outcome = await runModel(context(), { prompt: 'what happens after Start?', image: null, baseGraph: graph() });
    expect(outcome).toEqual({ kind: 'answer', text: 'An answer.' });
    expect(determineIntent).toHaveBeenCalledTimes(1);
    expect(routeModelRequest).not.toHaveBeenCalled();
  });

  it('makes one router call, in place of the classifier, for a prompt with a signal', async () => {
    route('dmn');
    await runModel(context(), { prompt: 'buat tabel keputusan diskon', image: null, baseGraph: graph(), decisions: decisions() });
    expect(routeModelRequest).toHaveBeenCalledTimes(1);
    expect(determineIntent).not.toHaveBeenCalled();
    expect(vi.mocked(routeModelRequest).mock.calls[0][2]).toEqual({
      workspaceOpen: false,
      decisionNames: ['Risk', 'Label'],
      selected: [],
      formWorkspace: { open: false, task: undefined },
      userTasks: [],
    });
  });

  it('routes a prompt without a signal while the Decisions workspace is open, and tells the router what is selected', async () => {
    route('dmn');
    await runModel(context(), {
      prompt: 'change this',
      image: null,
      baseGraph: null,
      decisions: decisions({ workspaceOpen: true, selectedIds: ['Rule_2'], selectedLabels: ['Row 2 · Risk'] }),
    });
    expect(routeModelRequest).toHaveBeenCalledTimes(1);
    expect(vi.mocked(routeModelRequest).mock.calls[0][2]).toMatchObject({ workspaceOpen: true, selected: ['Row 2 · Risk'] });
  });

  it('routes when a Business Rule Task is selected on the canvas, and a question when the diagram has decisions', async () => {
    route('bpmn');
    await runModel(context(), {
      prompt: 'rename this',
      image: null,
      baseGraph: graph(),
      selection: { refs: [{ kind: 'element', id: 'brt_1' }], overflow: 0 },
      decisions: decisions(),
    });
    expect(routeModelRequest).toHaveBeenCalledTimes(1);
    await runModel(context(), { prompt: 'which tasks are slow?', image: null, baseGraph: graph(), decisions: decisions() });
    expect(routeModelRequest).toHaveBeenCalledTimes(2);
  });

  it('never routes an image request', async () => {
    const { analyzeRichGraphFromImage } = await import('@/lib/llmTransport');
    vi.mocked(analyzeRichGraphFromImage).mockResolvedValue(graph());
    await runModel(context(), {
      prompt: 'make a decision table from this',
      image: { name: 'a.png', mediaType: 'image/png', data: 'x' } as never,
      baseGraph: null,
      decisions: decisions({ workspaceOpen: true }),
    });
    expect(routeModelRequest).not.toHaveBeenCalled();
    expect(changeDecisions).not.toHaveBeenCalled();
  });
});

describe('dispatch', () => {
  it('"bpmn" edits the diagram as before', async () => {
    route('bpmn');
    const outcome = await runModel(context(), { prompt: 'if gold then 20% off, if silver then 10% off', image: null, baseGraph: graph(), decisions: decisions() });
    expect(outcome.kind).toBe('graph');
    expect(changeDecisions).not.toHaveBeenCalled();
  });

  it('"both" edits the diagram with the named decisions as a hint and hands them on as the chain', async () => {
    vi.mocked(routeModelRequest).mockResolvedValue({
      intent: 'modify',
      kind: 'both',
      decisions: [{ name: 'Credit risk', brtId: 'brt_1' }, { name: 'Fee tier', brtId: 'gone' }, { name: 'Loan limit' }],
    });
    const steps = [{ name: 'Credit risk', brtId: 'brt_1' }, { name: 'Fee tier' }, { name: 'Loan limit' }];
    const outcome = await runModel(context(), { prompt: 'order process with decision tables', image: null, baseGraph: graph(), decisions: decisions() });
    expect(outcome).toMatchObject({ kind: 'graph', chain: steps });
    // A task id the diagram does not have is dropped.
    expect(vi.mocked(proposeGraphOps).mock.calls[0][3]).toMatchObject({ decisionSteps: steps });
    expect(vi.mocked(editRichGraph).mock.calls[0][3]).toMatchObject({ decisionSteps: steps });
    expect(changeDecisions).not.toHaveBeenCalled();
  });

  it('"both" on an empty canvas gives the hint to the first draft, and drops every task id', async () => {
    const { analyzeRichGraph } = await import('@/lib/llmTransport');
    vi.mocked(analyzeRichGraph).mockResolvedValue(graph());
    vi.mocked(routeModelRequest).mockResolvedValue({ intent: 'modify', kind: 'both', decisions: [{ name: 'Credit risk', brtId: 'brt_1' }] });
    const outcome = await runModel(context(), { prompt: 'a loan process with a decision table', image: null, baseGraph: null, decisions: decisions({ xml: null, names: [] }) });
    expect(outcome).toMatchObject({ kind: 'graph', chain: [{ name: 'Credit risk' }] });
    expect(vi.mocked(analyzeRichGraph).mock.calls[0][2]).toMatchObject({ decisionSteps: [{ name: 'Credit risk' }] });
  });

  it('"both" without a named decision is a plain diagram edit with no chain', async () => {
    route('both');
    const outcome = await runModel(context(), { prompt: 'order process with a decision table', image: null, baseGraph: graph(), decisions: decisions() });
    expect(outcome.kind).toBe('graph');
    expect(outcome).not.toHaveProperty('chain');
    expect(changeDecisions).not.toHaveBeenCalled();
  });

  it('"dmn" hands the named decisions on, so each new one can find its task', async () => {
    vi.mocked(routeModelRequest).mockResolvedValue({ intent: 'modify', kind: 'dmn', decisions: [{ name: 'Check risk', brtId: 'brt_1' }] });
    const outcome = await runModel(context(), { prompt: 'create a decision table for risk', image: null, baseGraph: graph(), decisions: decisions() });
    expect(outcome).toMatchObject({ kind: 'decisions', steps: [{ name: 'Check risk', brtId: 'brt_1' }] });
  });

  it('the offer card writes the decisions with no router call and no diagram edit', async () => {
    const outcome = await runModel(context(), {
      prompt: 'Create decision tables for: "Check risk"',
      image: null,
      baseGraph: graph(),
      decisions: decisions({ workspaceOpen: true, selectedIds: ['Rule_2'] }),
      decisionSteps: [{ name: 'Check risk' }],
    });
    expect(outcome).toMatchObject({ kind: 'decisions', steps: [{ name: 'Check risk' }] });
    expect(routeModelRequest).not.toHaveBeenCalled();
    expect(proposeGraphOps).not.toHaveBeenCalled();
    expect(vi.mocked(changeDecisions).mock.calls[0][0]).toMatchObject({ request: 'Create decision tables for: "Check risk"' });
  });

  it('"dmn" changes the decisions with the file, the selection, the variables, the history and the name, and applies nothing', async () => {
    route('dmn');
    const outcome = await runModel(context(), {
      prompt: 'make row 2 manual review',
      image: null,
      baseGraph: graph(),
      chat: [{ role: 'user', display: 'hi', payload: 'hi' }],
      decisions: decisions({ workspaceOpen: true, selectedIds: ['Rule_2'] }),
    });
    expect(outcome).toEqual({ kind: 'decisions', result: applied });
    expect(proposeGraphOps).not.toHaveBeenCalled();
    expect(vi.mocked(changeDecisions).mock.calls[0][0]).toMatchObject({
      xml: XML,
      target: 'c7',
      request: 'make row 2 manual review',
      selection: ['Rule_2'],
      variables: ['age', 'income'],
      history: expect.arrayContaining(['User: hi']),
      name: 'Loans',
      model: 'test-model',
    });
  });

  it('"dmn" on a diagram without decisions starts a new file', async () => {
    route('dmn');
    await runModel(context(), { prompt: 'create a decision table for discounts', image: null, baseGraph: null, decisions: decisions({ xml: null, names: [] }) });
    expect(vi.mocked(changeDecisions).mock.calls[0][0]).toMatchObject({ xml: null, selection: [] });
  });

  it('sends the canvas selection of the decisions workspace only while it is open', async () => {
    route('dmn');
    await runModel(context(), { prompt: 'change a rule in the decision table', image: null, baseGraph: graph(), decisions: decisions({ selectedIds: ['Rule_2'] }) });
    expect(vi.mocked(changeDecisions).mock.calls[0][0].selection).toEqual([]);
  });

  it('carries the one selected Business Rule Task, and none when two are selected or none is a task', async () => {
    route('dmn');
    const run = (ids: string[]) =>
      runModel(context(), {
        prompt: 'create a decision table for risk',
        image: null,
        baseGraph: graph(),
        selection: { refs: ids.map((id) => ({ kind: 'element' as const, id })), overflow: 0 },
        decisions: decisions(),
      });
    expect(await run(['brt_1'])).toMatchObject({ kind: 'decisions', brtId: 'brt_1' });
    expect(await run(['brt_1', 'brt_2'])).not.toHaveProperty('brtId');
    expect(await run(['start'])).not.toHaveProperty('brtId');
  });

  it('a clarify reply is a question to the user, an unsupported one an answer; neither changes anything', async () => {
    route('dmn');
    vi.mocked(changeDecisions).mockResolvedValueOnce({ kind: 'clarify', question: 'Which limit?', options: ['1000', '5000'], summary: '' });
    expect(await runModel(context(), { prompt: 'decision table', image: null, baseGraph: null, decisions: decisions() })).toEqual({
      kind: 'clarify',
      question: 'Which limit?',
      options: ['1000', '5000'],
    });
    vi.mocked(changeDecisions).mockResolvedValueOnce({ kind: 'unsupported', reason: 'Not possible here.', summary: '' });
    expect(await runModel(context(), { prompt: 'decision table', image: null, baseGraph: null, decisions: decisions() })).toEqual({
      kind: 'answer',
      text: 'Not possible here.',
    });
  });

  it('turns a DmnChangeError into the message of its code, not the internal text', async () => {
    route('dmn');
    vi.mocked(changeDecisions).mockRejectedValueOnce(new DmnChangeError('apply', 'op 2 points at Rule_missing'));
    const error = await runModel(context(), { prompt: 'decision table', image: null, baseGraph: null, decisions: decisions() }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain('nothing was changed');
    expect((error as Error).message).not.toContain('Rule_missing');
  });

  it('lets any other error through unchanged', async () => {
    route('dmn');
    const failure = new Error('provider down');
    vi.mocked(changeDecisions).mockRejectedValueOnce(failure);
    await expect(runModel(context(), { prompt: 'decision table', image: null, baseGraph: null, decisions: decisions() })).rejects.toBe(failure);
  });

  it('scrubs internal tags from the summary the user will read', async () => {
    route('dmn');
    vi.mocked(changeDecisions).mockResolvedValueOnce({ ...applied, summary: 'Done, see [DMN] and the decisionId.', unsupported: 'No [PROBLEMS].' });
    const outcome = await runModel(context(), { prompt: 'decision table', image: null, baseGraph: null, decisions: decisions() });
    if (outcome.kind !== 'decisions') throw new Error('expected decisions');
    expect(outcome.result.summary).not.toMatch(/\[DMN\]|decisionId/);
    expect(outcome.result.unsupported).not.toContain('[PROBLEMS]');
  });
});

describe('answers about decisions', () => {
  it('"talk" answers with a [DECISIONS] block from the stored decisions, with the selection, and no ids', async () => {
    route('bpmn', 'talk');
    const outcome = await runModel(context(), {
      prompt: 'what does this row do?',
      image: null,
      baseGraph: graph(),
      decisions: decisions({ workspaceOpen: true, selectedIds: ['Rule_2'] }),
    });
    expect(outcome).toEqual({ kind: 'answer', text: 'An answer.' });
    expect(changeDecisions).not.toHaveBeenCalled();
    const context_ = vi.mocked(explainRichGraph).mock.calls[0][3]?.context ?? '';
    expect(context_).toContain('[DECISIONS]');
    expect(context_).toContain('Used by: "Check risk"');
    expect(context_).toContain('Selected in the Decisions workspace: row 2 of "Risk"');
    expect(context_).toMatch(/^2\. when .*\(selected\)$/m);
    expect(context_).not.toMatch(/Decision_risk|Rule_2/);
  });

  it('leaves the selection out of the block while the workspace is closed', async () => {
    route('bpmn', 'talk');
    await runModel(context(), { prompt: 'what is the risk decision?', image: null, baseGraph: graph(), decisions: decisions({ selectedIds: ['Rule_2'] }) });
    expect(vi.mocked(explainRichGraph).mock.calls[0][3]?.context).not.toContain('Selected in the Decisions workspace');
  });

  it('adds no block, and still answers, when there are no decisions or the file cannot be read', async () => {
    route('bpmn', 'talk');
    await runModel(context(), { prompt: 'what decisions exist?', image: null, baseGraph: graph(), decisions: decisions({ xml: null }) });
    expect(vi.mocked(explainRichGraph).mock.calls[0][3]?.context ?? '').not.toContain('[DECISIONS]');
    await runModel(context(), { prompt: 'what decisions exist?', image: null, baseGraph: graph(), decisions: decisions({ xml: '<not-dmn' }) });
    expect(vi.mocked(explainRichGraph).mock.calls[1][3]?.context ?? '').not.toContain('[DECISIONS]');
  });

  it('adds the block to the answer of a classifier "talk" too, and not to a diagram answer without decisions', async () => {
    vi.mocked(determineIntent).mockResolvedValue('talk');
    await runModel(context(), { prompt: 'why?', image: null, baseGraph: graph() });
    expect(vi.mocked(explainRichGraph).mock.calls[0][3]?.context ?? '').toBe('');
  });
});

describe('router failure', () => {
  it('a failed router call falls back to the classifier for a question, and to an edit otherwise', async () => {
    vi.mocked(routeModelRequest).mockRejectedValue(new Error('router down'));
    vi.mocked(determineIntent).mockResolvedValue('talk');
    expect(await runModel(context(), { prompt: 'what is a hit policy?', image: null, baseGraph: graph() })).toEqual({ kind: 'answer', text: 'An answer.' });
    expect(determineIntent).toHaveBeenCalledTimes(1);
    const edit = await runModel(context(), { prompt: 'buat tabel keputusan diskon', image: null, baseGraph: graph() });
    expect(edit.kind).toBe('graph');
    expect(changeDecisions).not.toHaveBeenCalled();
  });

  it('an unreadable router reply is the same as a failed one', async () => {
    vi.mocked(routeModelRequest).mockResolvedValue(ROUTE_FALLBACK);
    vi.mocked(determineIntent).mockResolvedValue('talk');
    expect(await runModel(context(), { prompt: 'does it support DMN?', image: null, baseGraph: null })).toEqual({ kind: 'answer', text: 'An answer.' });
    expect(determineIntent).toHaveBeenCalledTimes(1);
  });

  it('a cancel during the router call is not swallowed', async () => {
    const controller = new AbortController();
    vi.mocked(routeModelRequest).mockImplementation(async () => {
      controller.abort();
      throw new Error('aborted');
    });
    await expect(runModel(context(controller), { prompt: 'decision table', image: null, baseGraph: graph() })).rejects.toThrow('aborted');
    expect(determineIntent).not.toHaveBeenCalled();
  });
});

describe('form requests', () => {
  function formGraph(extra: RichGraph['elements'] = []): RichGraph {
    const base = graph();
    return {
      ...base,
      elements: [
        { id: 'start', type: 'bpmn:StartEvent', name: 'Start' },
        { id: 'task_fill', type: 'bpmn:UserTask', name: 'Fill request' },
        { id: 'task_review', type: 'bpmn:UserTask', name: 'Review request' },
        ...extra,
        { id: 'end', type: 'bpmn:EndEvent', name: 'End' },
      ],
      flows: [
        { id: 'flow_1', from: 'start', to: 'task_fill', kind: 'sequence' },
        { id: 'flow_2', from: 'task_fill', to: 'task_review', kind: 'sequence' },
        { id: 'flow_3', from: 'task_review', to: 'end', kind: 'sequence' },
      ],
    };
  }
  const formOf = (taskId: string, locked = false): FormSpec => {
    const spec = createFormSpec(taskId, { fields: [field('reason', { origin: 'ai', label: 'Reason' })] });
    return locked ? { ...spec, meta: { ...spec.meta, locked: true } } : spec;
  };
  const screen = (forms: Record<string, FormSpec> = {}, reviewIds: string[] = []): ChatScreen => ({
    diagramName: 'Leave',
    warnings: [],
    reviewIds,
    forms: { forms },
  });
  const pick = (id: string) => ({ refs: [{ kind: 'element' as const, id }], overflow: 0 });
  const workspace = (over: Partial<ChatForms> = {}): ChatForms => ({ openTaskId: 'task_review', fieldIds: [], fieldLabels: [], ...over });
  const form = (action: 'create' | 'change', over: { tasks?: string[]; all?: boolean; intent?: 'talk' | 'modify' } = {}) =>
    vi.mocked(routeModelRequest).mockResolvedValue({
      intent: over.intent ?? 'modify',
      kind: 'form',
      decisions: [],
      form: { action, tasks: over.tasks ?? [], all: over.all ?? false },
    });
  const changed = (over: Partial<Extract<FormChangeResult, { kind: 'applied' }>> = {}): FormChangeResult => ({
    kind: 'applied',
    forms: [formOf('task_review')],
    summary: 'Added Email.',
    changes: [{ kind: 'added', taskId: 'task_review', label: 'Email', what: [] }],
    touchedProtected: [],
    newForms: [],
    issues: [],
    repairs: [],
    corrected: false,
    ...over,
  });
  beforeEach(() => {
    vi.mocked(changeForms).mockResolvedValue(changed());
  });

  it('makes no router call for a plain diagram edit, even when the diagram has User Tasks and forms', async () => {
    await runModel(context(), {
      prompt: 'add a task called Notify customer',
      image: null,
      baseGraph: formGraph(),
      selection: pick('task_review'),
      screen: screen({ task_review: formOf('task_review') }),
    });
    expect(routeModelRequest).not.toHaveBeenCalled();
    expect(changeForms).not.toHaveBeenCalled();
    expect(proposeGraphOps).toHaveBeenCalledTimes(1);
  });

  it('routes field words when a User Task is selected, tells the router the tasks, and changes the selected form', async () => {
    form('change');
    const stored = { task_review: formOf('task_review'), task_fill: formOf('task_fill', true) };
    const outcome = await runModel(context(), {
      prompt: 'tambah field email',
      image: null,
      baseGraph: formGraph(),
      selection: pick('task_review'),
      screen: screen(stored),
    });
    expect(routeModelRequest).toHaveBeenCalledTimes(1);
    expect(vi.mocked(routeModelRequest).mock.calls[0]![2]).toMatchObject({
      formWorkspace: { open: false },
      userTasks: [
        { name: 'Fill request', form: 'form, kept as it is' },
        { name: 'Review request', form: 'form' },
      ],
    });
    expect(determineIntent).not.toHaveBeenCalled();
    expect(editRichGraph).not.toHaveBeenCalled();
    expect(proposeGraphOps).not.toHaveBeenCalled();
    const input = vi.mocked(changeForms).mock.calls[0]![0];
    expect(input.targets.map((target) => [target.taskId, target.task, target.form])).toEqual([
      ['task_review', 'Review request', stored.task_review],
    ]);
    expect(input.request).toBe('tambah field email');
    expect(input.otherForms).toEqual([stored.task_fill]);
    expect(input.ctx).toBeDefined();
    expect(outcome).toMatchObject({ kind: 'forms-change', targets: [{ taskId: 'task_review' }] });
  });

  it('sends the open form and the picked fields to the router and the change call when the workspace is open', async () => {
    form('change');
    const stored = { task_review: formOf('task_review') };
    await runModel(context(), {
      prompt: 'jadikan wajib',
      image: null,
      baseGraph: formGraph(),
      screen: screen(stored),
      forms: workspace({ fieldIds: ['id_reason'], fieldLabels: ['Reason · Review request'] }),
    });
    expect(vi.mocked(routeModelRequest).mock.calls[0]![2]).toMatchObject({
      formWorkspace: { open: true, task: 'Review request' },
      selected: ['Reason · Review request'],
    });
    expect(vi.mocked(changeForms).mock.calls[0]![0]).toMatchObject({
      selection: ['id_reason'],
      focusTaskId: 'task_review',
      targets: [{ taskId: 'task_review' }],
    });
  });

  it('routes every prompt while the form workspace is open', async () => {
    route('bpmn', 'talk');
    await runModel(context(), { prompt: 'thanks', image: null, baseGraph: formGraph(), screen: screen(), forms: workspace() });
    expect(routeModelRequest).toHaveBeenCalledTimes(1);
  });

  it('a form question is answered with the open form and its picked fields in [FORMS]', async () => {
    form('change', { intent: 'talk' });
    const outcome = await runModel(context(), {
      prompt: 'what is this field?',
      image: null,
      baseGraph: formGraph(),
      screen: screen({ task_review: formOf('task_review') }),
      forms: workspace({ fieldIds: ['id_reason'], fieldLabels: ['Reason · Review request'] }),
    });
    expect(outcome).toEqual({ kind: 'answer', text: 'An answer.' });
    const opts = vi.mocked(explainRichGraph).mock.calls[0]![3]!;
    expect(opts.context).toContain('Fields of "Review request":');
    expect(opts.context).toContain('1. "Reason" short text, selected');
    expect(changeForms).not.toHaveBeenCalled();
  });

  it('hands whole forms to the generator, with the request and no model call of its own', async () => {
    form('create', { tasks: ['Fill request'] });
    const outcome = await runModel(context(), {
      prompt: 'buatkan form untuk Fill request',
      image: null,
      baseGraph: formGraph(),
      selection: pick('task_review'),
      screen: screen(),
    });
    expect(outcome).toEqual({ kind: 'forms-generate', taskIds: ['task_fill'], request: 'buatkan form untuk Fill request' });
    expect(changeForms).not.toHaveBeenCalled();
    expect(editRichGraph).not.toHaveBeenCalled();
  });

  it('"all" means the tasks without a form for a create, and the tasks with one for a change', async () => {
    form('create', { all: true });
    const stored = { task_fill: formOf('task_fill') };
    expect(await runModel(context(), { prompt: 'generate forms for all user tasks', image: null, baseGraph: formGraph(), screen: screen(stored) })).toMatchObject({
      kind: 'forms-generate',
      taskIds: ['task_review'],
    });
    form('change', { all: true });
    await runModel(context(), { prompt: 'make every email field required', image: null, baseGraph: formGraph(), screen: screen(stored) });
    expect(vi.mocked(changeForms).mock.calls[0]![0].targets.map((target) => target.taskId)).toEqual(['task_fill']);
  });

  it('refuses without a model call while an AI draft waits for review', async () => {
    form('change');
    const outcome = await runModel(context(), {
      prompt: 'add an email field to the form',
      image: null,
      baseGraph: formGraph(),
      selection: pick('task_review'),
      screen: screen({}, ['task_fill']),
    });
    expect(outcome).toMatchObject({ kind: 'forms-blocked', openForm: 'task_fill', review: true });
    expect(changeForms).not.toHaveBeenCalled();
    form('create');
    expect(
      await runModel(context(), { prompt: 'generate the form', image: null, baseGraph: formGraph(), selection: pick('task_review'), screen: screen({}, ['task_fill']) }),
    ).toMatchObject({ kind: 'forms-blocked', review: true });
  });

  it('asks before changing a form kept as it is, and changes nothing when the user declines', async () => {
    form('change');
    const base = {
      prompt: 'add an email field to the form',
      image: null,
      baseGraph: formGraph(),
      selection: pick('task_review'),
      screen: screen({ task_review: formOf('task_review', true) }),
    };
    const refuse = vi.fn(async () => false);
    const declined = await runModel({ ...context(), requestConfirmation: refuse }, base);
    expect(refuse).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining('Review request') }));
    expect(declined).toMatchObject({ kind: 'forms-blocked' });
    expect(changeForms).not.toHaveBeenCalled();
    const allow = vi.fn(async () => true);
    expect((await runModel({ ...context(), requestConfirmation: allow }, base)).kind).toBe('forms-change');
    expect(changeForms).toHaveBeenCalledTimes(1);
  });

  it('asks which task when nothing says it, with the task names and no model call', async () => {
    form('change');
    const outcome = await runModel(context(), { prompt: 'add an email field', image: null, baseGraph: formGraph(), screen: screen() });
    expect(outcome).toEqual({ kind: 'clarify', question: 'Which task’s form?', options: ['Fill request', 'Review request'] });
    expect(changeForms).not.toHaveBeenCalled();
  });

  it('a task named in the prompt wins over the selection', async () => {
    form('change');
    await runModel(context(), { prompt: 'add an email field to Fill request', image: null, baseGraph: formGraph(), selection: pick('task_review'), screen: screen() });
    expect(vi.mocked(changeForms).mock.calls[0]![0].targets.map((target) => target.taskId)).toEqual(['task_fill']);
  });

  it('refuses a change to too many forms at once', async () => {
    const many = Array.from({ length: 6 }, (_, i) => ({ id: `ut_${i}`, type: 'bpmn:UserTask' as const, name: `Step ${i}` }));
    const base = formGraph(many);
    form('change', { all: true });
    const stored = Object.fromEntries(base.elements.filter((e) => e.type === 'bpmn:UserTask').map((e) => [e.id, formOf(e.id)]));
    const outcome = await runModel(context(), {
      prompt: 'make every field required',
      image: null,
      baseGraph: { ...base, flows: [...base.flows, ...many.map((e, i) => ({ id: `fx_${i}`, from: i === 0 ? 'task_review' : `ut_${i - 1}`, to: e.id, kind: 'sequence' as const }))] },
      screen: screen(stored),
    });
    expect(outcome).toEqual({ kind: 'forms-blocked', text: 'That is too many forms at once. Name one or two tasks.' });
    expect(changeForms).not.toHaveBeenCalled();
  });

  it('turns the model\'s question, its refusal and a failed change into a clarify, an answer and an error without internals', async () => {
    form('change');
    const base = { prompt: 'add an email field to the form', image: null, baseGraph: formGraph(), selection: pick('task_review'), screen: screen() };
    vi.mocked(changeForms).mockResolvedValueOnce({ kind: 'clarify', question: 'Which one?', options: ['A', 'B'], summary: '' });
    expect(await runModel(context(), base)).toEqual({ kind: 'clarify', question: 'Which one?', options: ['A', 'B'] });
    vi.mocked(changeForms).mockResolvedValueOnce({ kind: 'unsupported', reason: 'Cannot copy fields.', summary: '' });
    expect(await runModel(context(), base)).toEqual({ kind: 'answer', text: 'Cannot copy fields.' });
    vi.mocked(changeForms).mockRejectedValueOnce(new FormChangeError('apply', 'op 1 (updateField): notFound'));
    await expect(runModel(context(), base)).rejects.toThrow(/did not fit the forms/);
  });

  it('does not swallow a cancel during the change call', async () => {
    form('change');
    const controller = new AbortController();
    vi.mocked(changeForms).mockImplementation(async () => {
      controller.abort();
      return changed();
    });
    const outcome = await runModel(context(controller), {
      prompt: 'add an email field to the form',
      image: null,
      baseGraph: formGraph(),
      selection: pick('task_review'),
      screen: screen(),
    });
    expect(outcome).toEqual({ kind: 'cancelled' });
  });

  it('still edits the diagram when the router reads a request that mentions a form as a diagram edit', async () => {
    route('bpmn');
    const outcome = await runModel(context(), { prompt: 'add a user task to fill the leave form', image: null, baseGraph: formGraph(), screen: screen() });
    expect(outcome.kind).toBe('graph');
    expect(changeForms).not.toHaveBeenCalled();
  });

  it('falls back to the classifier, and so to an answer, when the router fails on a form request', async () => {
    vi.mocked(routeModelRequest).mockRejectedValue(new Error('router down'));
    vi.mocked(determineIntent).mockResolvedValue('talk');
    const outcome = await runModel(context(), { prompt: 'add a field to the form', image: null, baseGraph: formGraph(), screen: screen() });
    expect(outcome).toEqual({ kind: 'answer', text: 'An answer.' });
    expect(editRichGraph).not.toHaveBeenCalled();
    expect(changeForms).not.toHaveBeenCalled();
  });

  it('answers a form request when the diagram has no User Task', async () => {
    form('change');
    const outcome = await runModel(context(), { prompt: 'add an email field to the form', image: null, baseGraph: graph(), screen: screen() });
    expect(outcome).toEqual({ kind: 'answer', text: 'An answer.' });
    expect(changeForms).not.toHaveBeenCalled();
  });
});
