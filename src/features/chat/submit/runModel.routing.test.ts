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
  hasProcessSubject: vi.fn(async () => true),
  isConcreteRequest: vi.fn(async () => true),
  outlineNewDiagram: vi.fn(),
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
import type { ChatMessage } from '../types';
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

function context(controller = new AbortController(), studioMessageId = 'msg-test'): SubmitContext {
  return {
    modeler: {} as BpmnModeler,
    signal: controller.signal,
    studioMessageId,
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

describe('Studio message id', () => {
  const sentIds = () =>
    [routeModelRequest, proposeGraphOps, editRichGraph].flatMap((fn) =>
      vi.mocked(fn).mock.calls.flatMap((call) => call.map((arg) => (arg as { studioMessageId?: string } | undefined)?.studioMessageId).filter(Boolean)),
    );

  it('puts the submission id on every model call of a routed edit, and a new submission has its own', async () => {
    const request = { prompt: 'buat tabel keputusan diskon', image: null, baseGraph: graph(), decisions: decisions() };
    route('both');
    await runModel(context(undefined, 'msg-one'), request);
    expect(sentIds().length).toBeGreaterThan(1);
    expect(new Set(sentIds())).toEqual(new Set(['msg-one']));

    vi.mocked(routeModelRequest).mockClear();
    vi.mocked(proposeGraphOps).mockClear();
    vi.mocked(editRichGraph).mockClear();
    await runModel(context(undefined, 'msg-two'), request);
    expect(new Set(sentIds())).toEqual(new Set(['msg-two']));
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
      route: 'dmn',
    });
    vi.mocked(changeDecisions).mockResolvedValueOnce({ kind: 'unsupported', reason: 'Not possible here.', summary: '' });
    expect(await runModel(context(), { prompt: 'decision table', image: null, baseGraph: null, decisions: decisions() })).toEqual({
      kind: 'answer',
      text: 'Not possible here.',
      route: 'dmn',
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

describe('advice, review and analysis prompts', () => {
  it('sends an advice prompt to the classifier and answers when it says talk, with no edit call', async () => {
    vi.mocked(determineIntent).mockResolvedValue('talk');
    const outcome = await runModel(context(), { prompt: 'kasih saran perbaikan untuk proses ini', image: null, baseGraph: graph() });
    expect(outcome).toEqual({ kind: 'answer', text: 'An answer.' });
    expect(determineIntent).toHaveBeenCalledTimes(1);
    expect(proposeGraphOps).not.toHaveBeenCalled();
    expect(editRichGraph).not.toHaveBeenCalled();
  });

  it('strips SUGGEST lines from an answer and returns them as suggestions', async () => {
    vi.mocked(determineIntent).mockResolvedValue('talk');
    vi.mocked(explainRichGraph).mockResolvedValue('Add a rejection path.\nSUGGEST: Add a rejection path after Start');
    const outcome = await runModel(context(), { prompt: 'kasih saran untuk proses ini', image: null, baseGraph: graph() });
    expect(outcome).toEqual({ kind: 'answer', text: 'Add a rejection path.', suggestions: ['Add a rejection path after Start'] });
  });

  it('returns FINDING lines as findings and drops the suggestions', async () => {
    vi.mocked(determineIntent).mockResolvedValue('talk');
    vi.mocked(explainRichGraph).mockResolvedValue('One problem.\nFINDING: start | No trigger in RichGraph | Name Start\nSUGGEST: Name Start');
    const outcome = await runModel(context(), { prompt: 'cek proses ini', image: null, baseGraph: graph() });
    expect(outcome).toEqual({
      kind: 'answer',
      text: 'One problem.',
      findings: [{ elementId: 'start', name: expect.any(String), problem: 'No trigger in diagram', fix: 'Name Start' }],
    });
  });

  it('passes the answer on while it is written, filtered, and nothing after an abort', async () => {
    vi.mocked(determineIntent).mockResolvedValue('talk');
    const controller = new AbortController();
    const onAnswerText = vi.fn();
    vi.mocked(explainRichGraph).mockImplementation(async (_graph, _question, _model, opts) => {
      opts?.onText?.('One bpmn:UserTask here\nFINDING: sta');
      controller.abort();
      opts?.onText?.('later text');
      return 'An answer.';
    });
    await runModel({ ...context(controller), onAnswerText }, { prompt: 'cek proses ini', image: null, baseGraph: graph() });
    expect(onAnswerText.mock.calls).toEqual([['One User Task here']]);
  });

  it('answers instead of editing when the classifier throws', async () => {
    vi.mocked(determineIntent).mockRejectedValue(new Error('classifier down'));
    const outcome = await runModel(context(), { prompt: 'review diagram ini', image: null, baseGraph: graph() });
    expect(outcome.kind).toBe('answer');
    expect(proposeGraphOps).not.toHaveBeenCalled();
    expect(editRichGraph).not.toHaveBeenCalled();
  });

  it('answers when the edit call replies {"talk":true}, and applies nothing', async () => {
    vi.mocked(proposeGraphOps).mockResolvedValue({ talk: true });
    const outcome = await runModel(context(), { prompt: 'tambah approval manager', image: null, baseGraph: graph() });
    expect(outcome).toEqual({ kind: 'answer', text: 'An answer.' });
    expect(explainRichGraph).toHaveBeenCalledTimes(1);
    expect(editRichGraph).not.toHaveBeenCalled();
  });
});

describe('confirmed edit', () => {
  it('closes the talk exit of the edit call when the intent check said modify, and leaves it open for a clear command', async () => {
    vi.mocked(determineIntent).mockResolvedValue('modify');
    vi.mocked(proposeGraphOps).mockResolvedValue({ needsFullGraph: true });
    await runModel(context(), { prompt: 'review the flow and fix what is wrong', image: null, baseGraph: graph() });
    expect(determineIntent).toHaveBeenCalledTimes(1);
    expect(vi.mocked(proposeGraphOps).mock.calls[0]![3]).toMatchObject({ confirmedEdit: true });

    vi.mocked(determineIntent).mockClear();
    vi.mocked(proposeGraphOps).mockClear();
    await runModel(context(), { prompt: 'add an approval step after Notify', image: null, baseGraph: graph() });
    expect(determineIntent).not.toHaveBeenCalled();
    expect(vi.mocked(proposeGraphOps).mock.calls[0]![3]).toMatchObject({ confirmedEdit: false });
  });
});

describe('confirmed edit still answered talk', () => {
  it('runs the full edit instead of answering when the intent check said modify and the edit call replies talk', async () => {
    vi.mocked(determineIntent).mockResolvedValue('modify');
    vi.mocked(proposeGraphOps).mockResolvedValue({ talk: true });
    vi.mocked(editRichGraph).mockResolvedValue(graph());
    const outcome = await runModel(context(), { prompt: 'can you add a rejection path?', image: null, baseGraph: graph() });
    expect(outcome.kind).not.toBe('answer');
    expect(editRichGraph).toHaveBeenCalledTimes(1);
    expect(explainRichGraph).not.toHaveBeenCalled();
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

  it('routes field words without a selection when the diagram has forms', async () => {
    form('change', { tasks: ['Review request'] });
    await runModel(context(), {
      prompt: 'make the email required',
      image: null,
      baseGraph: formGraph(),
      screen: screen({ task_review: formOf('task_review') }),
    });
    expect(routeModelRequest).toHaveBeenCalledTimes(1);
    expect(changeForms).toHaveBeenCalledTimes(1);
  });

  it('does not route a single field word without a selection, even when the diagram has forms', async () => {
    await runModel(context(), {
      prompt: 'rename the email task',
      image: null,
      baseGraph: formGraph(),
      screen: screen({ task_review: formOf('task_review') }),
    });
    expect(routeModelRequest).not.toHaveBeenCalled();
  });

  it('asks instead of editing the diagram when the form signal opened the gate and the router failed', async () => {
    vi.mocked(routeModelRequest).mockRejectedValue(new Error('router down'));
    const outcome = await runModel(context(), {
      prompt: 'make the email required',
      image: null,
      baseGraph: formGraph(),
      selection: pick('task_review'),
      screen: screen({ task_review: formOf('task_review') }),
    });
    expect(outcome.kind).toBe('answer');
    expect((outcome as { text: string }).text).toContain('Review request');
    expect(editRichGraph).not.toHaveBeenCalled();
    expect(proposeGraphOps).not.toHaveBeenCalled();
    expect(changeForms).not.toHaveBeenCalled();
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
    expect(outcome).toEqual({ kind: 'answer', text: 'An answer.', route: 'form' });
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
    expect(outcome).toEqual({ kind: 'clarify', question: 'Which task’s form?', options: ['Fill request', 'Review request'], route: 'form' });
    expect(changeForms).not.toHaveBeenCalled();
  });

  it('a task named in the prompt wins over the selection', async () => {
    form('change');
    await runModel(context(), { prompt: 'add an email field to Fill request', image: null, baseGraph: formGraph(), selection: pick('task_review'), screen: screen() });
    expect(vi.mocked(changeForms).mock.calls[0]![0].targets.map((target) => target.taskId)).toEqual(['task_fill']);
  });

  // The two tasks of `formGraph`, then `n - 2` more, all with a form: "every form" names all of them.
  function many(n: number) {
    const extra = Array.from({ length: n - 2 }, (_, i) => ({ id: `ut_${i}`, type: 'bpmn:UserTask' as const, name: `Step ${i}` }));
    const base = formGraph(extra);
    const stored = Object.fromEntries(base.elements.filter((e) => e.type === 'bpmn:UserTask').map((e) => [e.id, formOf(e.id)]));
    const flows = [...base.flows, ...extra.map((e, i) => ({ id: `fx_${i}`, from: i === 0 ? 'task_review' : `ut_${i - 1}`, to: e.id, kind: 'sequence' as const }))];
    return { baseGraph: { ...base, flows }, screen: screen(stored), stored };
  }
  const everyForm = (n: number, ctx = context()) => {
    form('change', { all: true });
    return runModel(ctx, { prompt: 'make every field required', image: null, ...many(n) });
  };
  const idsOf = (call: number) => vi.mocked(changeForms).mock.calls[call]![0].targets.map((target) => target.taskId);
  const changedFor = (...taskIds: string[]) =>
    changed({
      forms: taskIds.map((id) => formOf(id)),
      summary: `Changed ${taskIds.join(' ')}.`,
      changes: taskIds.map((taskId) => ({ kind: 'updated' as const, taskId, label: 'Reason', what: [] })),
    });

  it('runs 5 forms in one call, without a batch status', async () => {
    const hold = vi.fn();
    await everyForm(5, { ...context(), holdStatus: hold });
    expect(changeForms).toHaveBeenCalledTimes(1);
    expect(hold).not.toHaveBeenCalled();
  });

  it('splits 7 forms into 2 calls with the same request and history, one after the other, and joins them into one outcome', async () => {
    vi.mocked(changeForms).mockImplementation(async (input) => changedFor(...input.targets.map((target) => target.taskId)));
    const hold = vi.fn();
    const release = vi.fn();
    const outcome = await everyForm(7, { ...context(), holdStatus: hold, releaseStatus: release });
    expect(changeForms).toHaveBeenCalledTimes(2);
    expect(idsOf(0)).toEqual(['task_fill', 'task_review', 'ut_0', 'ut_1', 'ut_2']);
    expect(idsOf(1)).toEqual(['ut_3', 'ut_4']);
    for (const call of vi.mocked(changeForms).mock.calls) expect(call[0].request).toBe('make every field required');
    expect(hold.mock.calls.map((call) => call[0])).toEqual(['Updating forms 1/2…', 'Updating forms 2/2…']);
    expect(release).toHaveBeenCalledTimes(1);
    expect(outcome).toMatchObject({ kind: 'forms-change' });
    if (outcome.kind !== 'forms-change') return;
    expect(outcome.result.forms.map((spec) => spec.taskId)).toEqual(['task_fill', 'task_review', 'ut_0', 'ut_1', 'ut_2', 'ut_3', 'ut_4']);
    expect(outcome.result.summary).toBe('Changed task_fill task_review ut_0 ut_1 ut_2. Changed ut_3 ut_4.');
    expect(outcome.targets).toHaveLength(7);
    expect(outcome.notChanged).toBeUndefined();
  });

  it('gives the second batch the first batch\'s changes as the other forms, and never its own forms', async () => {
    vi.mocked(changeForms).mockImplementation(async (input) => changedFor(...input.targets.map((target) => target.taskId)));
    await everyForm(7);
    const second = vi.mocked(changeForms).mock.calls[1]![0];
    expect(second.otherForms!.map((spec) => spec.taskId).sort()).toEqual(['task_fill', 'task_review', 'ut_0', 'ut_1', 'ut_2']);
  });

  it('asks once about forms kept as it is, before the first call, for the whole request', async () => {
    const { baseGraph, stored } = many(7);
    const lockedStored = { ...stored, task_fill: formOf('task_fill', true), ut_4: formOf('ut_4', true) };
    form('change', { all: true });
    const confirm = vi.fn(async () => true);
    vi.mocked(changeForms).mockImplementation(async () => {
      expect(confirm).toHaveBeenCalledTimes(1);
      return changed();
    });
    await runModel({ ...context(), requestConfirmation: confirm }, { prompt: 'make every field required', image: null, baseGraph, screen: screen(lockedStored) });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining('Fill request, Step 4') }));
    expect(changeForms).toHaveBeenCalledTimes(2);
  });

  it('calls nothing when the user declines the one question', async () => {
    const { baseGraph, stored } = many(7);
    form('change', { all: true });
    const outcome = await runModel(
      { ...context(), requestConfirmation: async () => false },
      { prompt: 'make every field required', image: null, baseGraph, screen: screen({ ...stored, ut_4: formOf('ut_4', true) }) },
    );
    expect(outcome).toMatchObject({ kind: 'forms-blocked', text: 'Nothing was changed. The form stays as it is.' });
    expect(changeForms).not.toHaveBeenCalled();
  });

  it('keeps the batch that applied when the other asks a question, and lists the forms it left', async () => {
    vi.mocked(changeForms)
      .mockResolvedValueOnce(changedFor('task_fill', 'task_review', 'ut_0', 'ut_1', 'ut_2'))
      .mockResolvedValueOnce({ kind: 'clarify', question: 'Which field?', options: ['A'], summary: '' });
    const outcome = await everyForm(7);
    expect(outcome).toMatchObject({
      kind: 'forms-change',
      notChanged: [
        { taskId: 'ut_3', task: 'Step 3', reason: 'Which field?' },
        { taskId: 'ut_4', task: 'Step 4', reason: 'Which field?' },
      ],
    });
    if (outcome.kind === 'forms-change') expect(outcome.result.forms).toHaveLength(5);
  });

  it('keeps going after a bad reply and lists that batch with the plain error', async () => {
    vi.mocked(changeForms)
      .mockRejectedValueOnce(new FormChangeError('apply', 'op 1 (updateField): notFound'))
      .mockResolvedValueOnce(changedFor('ut_3', 'ut_4'));
    const outcome = await everyForm(7);
    expect(changeForms).toHaveBeenCalledTimes(2);
    expect(outcome).toMatchObject({ kind: 'forms-change' });
    if (outcome.kind !== 'forms-change') return;
    expect(outcome.result.forms.map((spec) => spec.taskId)).toEqual(['ut_3', 'ut_4']);
    expect(outcome.notChanged).toHaveLength(5);
    expect(outcome.notChanged![0]!.reason).toMatch(/did not fit the forms/);
    expect(JSON.stringify(outcome.notChanged)).not.toContain('notFound');
  });

  it('stops after a provider failure, lists the rest, and keeps what applied', async () => {
    const big = many(12);
    form('change', { all: true });
    vi.mocked(changeForms)
      .mockResolvedValueOnce(changedFor('task_fill', 'task_review', 'ut_0', 'ut_1', 'ut_2'))
      .mockRejectedValueOnce(new Error('HTTP 503'));
    const outcome = await runModel(context(), { prompt: 'make every field required', image: null, ...big });
    expect(changeForms).toHaveBeenCalledTimes(2);
    expect(outcome).toMatchObject({ kind: 'forms-change' });
    if (outcome.kind !== 'forms-change') return;
    expect(outcome.notChanged!.map((item) => item.taskId)).toEqual(['ut_3', 'ut_4', 'ut_5', 'ut_6', 'ut_7', 'ut_8', 'ut_9']);
    expect(outcome.notChanged![0]!.reason).toBe('HTTP 503');
  });

  it('answers as one call would when no batch applied: the first question, else the first refusal, else the first error', async () => {
    vi.mocked(changeForms).mockResolvedValue({ kind: 'clarify', question: 'Which one?', options: ['A'], summary: '' });
    expect(await everyForm(7)).toEqual({ kind: 'clarify', question: 'Which one?', options: ['A'], route: 'form' });
    vi.mocked(changeForms).mockReset().mockResolvedValue({ kind: 'unsupported', reason: 'Cannot copy fields.', summary: '' });
    expect(await everyForm(7)).toEqual({ kind: 'answer', text: 'Cannot copy fields.', route: 'form' });
    vi.mocked(changeForms).mockReset().mockRejectedValue(new FormChangeError('invalid', 'x'));
    await expect(everyForm(7)).rejects.toThrow(/did not answer with usable changes/);
    vi.mocked(changeForms).mockReset().mockRejectedValue(new Error('HTTP 503'));
    await expect(everyForm(7)).rejects.toThrow('HTTP 503');
    expect(changeForms).toHaveBeenCalledTimes(1);
  });

  it('stops at a cancel between batches: no further call, nothing to apply', async () => {
    const controller = new AbortController();
    vi.mocked(changeForms).mockImplementation(async () => {
      controller.abort();
      return changed();
    });
    const release = vi.fn();
    expect(await everyForm(7, { ...context(controller), releaseStatus: release })).toEqual({ kind: 'cancelled' });
    expect(changeForms).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('treats a cancel that makes a batch throw as a cancel', async () => {
    const controller = new AbortController();
    vi.mocked(changeForms).mockImplementation(async () => {
      controller.abort();
      throw new Error('aborted');
    });
    expect(await everyForm(7, context(controller))).toEqual({ kind: 'cancelled' });
  });

  it('lists a form too large for one call as not changed, and refuses when every form is that large', async () => {
    const huge = (taskId: string) =>
      createFormSpec(taskId, { fields: Array.from({ length: 200 }, (_, i) => field(`k${i}`, { origin: 'ai', label: `Field number ${i} with a label` })) });
    form('change', { all: true });
    const small = many(3);
    const base = { prompt: 'make every field required', image: null, baseGraph: small.baseGraph };
    const outcome = await runModel(context(), { ...base, screen: screen({ ...small.stored, task_fill: huge('task_fill') }) });
    expect(idsOf(0)).toEqual(['task_review', 'ut_0']);
    expect(outcome).toMatchObject({ kind: 'forms-change', notChanged: [{ taskId: 'task_fill', reason: expect.stringContaining('too large') }] });
    vi.mocked(changeForms).mockClear();
    const all = Object.fromEntries(Object.keys(small.stored).map((id) => [id, huge(id)]));
    expect(await runModel(context(), { ...base, screen: screen(all) })).toMatchObject({ kind: 'forms-blocked', text: expect.stringContaining('too large') });
    expect(changeForms).not.toHaveBeenCalled();
  });

  it('uses 4 calls for 20 forms and refuses 21 without a call, naming the count', async () => {
    vi.mocked(changeForms).mockImplementation(async (input) => changedFor(...input.targets.map((target) => target.taskId)));
    await everyForm(20);
    expect(changeForms).toHaveBeenCalledTimes(4);
    vi.mocked(changeForms).mockClear();
    const outcome = await everyForm(21);
    expect(outcome).toEqual({
      kind: 'forms-blocked',
      text: 'That is 21 forms, more than the chat updates in one request (20 at most). Name the tasks you want, a few at a time.',
    });
    expect(changeForms).not.toHaveBeenCalled();
  });

  it('turns the model\'s question, its refusal and a failed change into a clarify, an answer and an error without internals', async () => {
    form('change');
    const base = { prompt: 'add an email field to the form', image: null, baseGraph: formGraph(), selection: pick('task_review'), screen: screen() };
    vi.mocked(changeForms).mockResolvedValueOnce({ kind: 'clarify', question: 'Which one?', options: ['A', 'B'], summary: '' });
    expect(await runModel(context(), base)).toEqual({ kind: 'clarify', question: 'Which one?', options: ['A', 'B'], route: 'form' });
    vi.mocked(changeForms).mockResolvedValueOnce({ kind: 'unsupported', reason: 'Cannot copy fields.', summary: '' });
    expect(await runModel(context(), base)).toEqual({ kind: 'answer', text: 'Cannot copy fields.', route: 'form' });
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
    expect(outcome).toEqual({ kind: 'answer', text: 'An answer.', route: 'form' });
    expect(changeForms).not.toHaveBeenCalled();
  });
});

describe('sticky route (a short follow-up of a form or decisions turn)', () => {
  const tasks = (): RichGraph => ({
    ...graph(),
    elements: [
      { id: 'start', type: 'bpmn:StartEvent', name: 'Start' },
      { id: 'task_fill', type: 'bpmn:UserTask', name: 'Collect Documents' },
      { id: 'task_review', type: 'bpmn:UserTask', name: 'Extend Probation' },
      { id: 'end', type: 'bpmn:EndEvent', name: 'End' },
    ],
    flows: [
      { id: 'flow_1', from: 'start', to: 'task_fill', kind: 'sequence' },
      { id: 'flow_2', from: 'task_fill', to: 'task_review', kind: 'sequence' },
      { id: 'flow_3', from: 'task_review', to: 'end', kind: 'sequence' },
    ],
  });
  const screen = (): ChatScreen => ({
    diagramName: 'Onboarding',
    warnings: [],
    reviewIds: [],
    forms: {
      forms: {
        task_fill: createFormSpec('task_fill', { fields: [field('name', { origin: 'ai', label: 'Nama' })] }),
        task_review: createFormSpec('task_review', { fields: [field('result', { origin: 'ai', label: 'Hasil' })] }),
      },
    },
  });
  const after = (route?: 'form' | 'dmn'): ChatMessage[] => [
    { role: 'user', display: 'rename the forms', payload: 'rename the forms' },
    { role: 'assistant', display: 'Which ones?', payload: 'Which ones?', ...(route && { route }) },
  ];
  const named = '"Collect Documents" and "Extend Probation"';

  beforeEach(() => {
    vi.mocked(changeForms).mockResolvedValue({
      kind: 'applied',
      forms: [],
      summary: 'Renamed.',
      changes: [],
      touchedProtected: [],
      newForms: [],
      issues: [],
      repairs: [],
      corrected: false,
    });
  });

  it('opens the gate for a short answer after a form turn and changes the two named forms', async () => {
    vi.mocked(routeModelRequest).mockResolvedValue({
      intent: 'modify',
      kind: 'form',
      decisions: [],
      form: { action: 'change', tasks: ['Collect Documents', 'Extend Probation'], all: false },
    });
    const outcome = await runModel(context(), { prompt: named, image: null, baseGraph: tasks(), screen: screen(), chat: after('form') });
    expect(routeModelRequest).toHaveBeenCalledTimes(1);
    expect(vi.mocked(routeModelRequest).mock.calls[0]![2]).toMatchObject({ previous: 'form' });
    expect(proposeGraphOps).not.toHaveBeenCalled();
    expect(vi.mocked(changeForms).mock.calls[0]![0].targets.map((target) => target.taskId)).toEqual(['task_fill', 'task_review']);
    expect(outcome.kind).toBe('forms-change');
  });

  it('keeps today\'s path (no router call) for the same prompt after a turn that was not a form turn', async () => {
    // The prompt names two tasks and no edit verb, so the classifier judges it before the edit call.
    vi.mocked(determineIntent).mockResolvedValue('modify');
    await runModel(context(), { prompt: named, image: null, baseGraph: tasks(), screen: screen(), chat: after() });
    expect(routeModelRequest).not.toHaveBeenCalled();
    expect(proposeGraphOps).toHaveBeenCalledTimes(1);
  });

  it('expires after one turn: a stamp two replies back does not open the gate', async () => {
    const chat: ChatMessage[] = [
      ...after('form'),
      { role: 'user', display: 'ok', payload: 'ok' },
      { role: 'assistant', display: 'Done.', payload: 'Done.' },
    ];
    await runModel(context(), { prompt: named, image: null, baseGraph: tasks(), screen: screen(), chat });
    expect(routeModelRequest).not.toHaveBeenCalled();
  });

  it('a clear diagram edit does not open the gate', async () => {
    await runModel(context(), { prompt: 'add a task called Notify customer', image: null, baseGraph: tasks(), screen: screen(), chat: after('form') });
    expect(routeModelRequest).not.toHaveBeenCalled();
  });

  it('a long message does not open the gate', async () => {
    const long = 'please also make sure that the process continues with a longer description of what we want here and there, as discussed';
    await runModel(context(), { prompt: long, image: null, baseGraph: tasks(), screen: screen(), chat: after('dmn') });
    expect(routeModelRequest).not.toHaveBeenCalled();
  });

  it('opens the gate for a short answer after a decisions turn and changes the decisions', async () => {
    route('dmn');
    const outcome = await runModel(context(), { prompt: 'high', image: null, baseGraph: tasks(), decisions: decisions(), chat: after('dmn') });
    expect(vi.mocked(routeModelRequest).mock.calls[0]![2]).toMatchObject({ previous: 'dmn' });
    expect(outcome.kind).toBe('decisions');
  });

  it('marks an answer or a question of a form or decisions verdict, so the next turn can continue it', async () => {
    vi.mocked(routeModelRequest).mockResolvedValue({ intent: 'talk', kind: 'form', decisions: [], form: { action: 'change', tasks: [], all: false } });
    expect(await runModel(context(), { prompt: 'which forms can you change?', image: null, baseGraph: tasks(), screen: screen() })).toEqual({
      kind: 'answer',
      text: 'An answer.',
      route: 'form',
    });
    route('dmn');
    vi.mocked(changeDecisions).mockResolvedValue({ kind: 'clarify', question: 'Which value wins?', options: ['high', 'low'], summary: '' });
    expect(await runModel(context(), { prompt: 'buat tabel keputusan diskon', image: null, baseGraph: tasks(), decisions: decisions() })).toMatchObject({
      kind: 'clarify',
      route: 'dmn',
    });
    route('bpmn', 'talk');
    expect(await runModel(context(), { prompt: 'what is in the diagram? tabel', image: null, baseGraph: tasks(), decisions: decisions({ workspaceOpen: true }) })).toEqual({
      kind: 'answer',
      text: 'An answer.',
    });
  });
});
