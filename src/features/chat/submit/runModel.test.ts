import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import draft from '@/lib/fixtures/ftth-draft.json';
import { RichGraph } from '@/lib/richGraphSchema';
import { parseGraphEditPlan, type EditPlanOp } from '@/lib/richGraphOps';
import { clearDiagnostics, getDiagnostics } from '@/lib/diagnostics';

vi.mock('@/lib/llmTransport', () => ({
  analyzeRichGraph: vi.fn(),
  analyzeRichGraphFromImage: vi.fn(),
  determineIntent: vi.fn(),
  editRichGraph: vi.fn(),
  explainRichGraph: vi.fn(),
  hasProcessSubject: vi.fn(async () => true),
  isConcreteRequest: vi.fn(async () => true),
  outlineNewDiagram: vi.fn(), interviewQuestion: vi.fn(),
  proposeGraphOps: vi.fn(),
  repairRichGraph: vi.fn(),
  routeModelRequest: vi.fn(),
}));

import {
  analyzeRichGraph,
  analyzeRichGraphFromImage,
  determineIntent,
  editRichGraph,
  explainRichGraph,
  hasProcessSubject,
  isConcreteRequest,
  outlineNewDiagram,
  proposeGraphOps,
  repairRichGraph,
  routeModelRequest,
} from '@/lib/llmTransport';
import { runModel } from './runModel';
import type { ChatMessage } from '../types';
import type { ChatScreen, SubmitContext } from './types';
import { createFormSpec } from '@/lib/forms/formSpec';

function graph(taskName = 'Review'): RichGraph {
  return {
    version: 1,
    description: `Process with ${taskName}`,
    meta: {
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      originalPrompt: '',
      editHistory: [],
    },
    process: { id: 'process_1', name: 'Process', kind: 'process' },
    elements: [
      { id: 'start', type: 'bpmn:StartEvent', name: 'Start' },
      { id: 'task_review', type: 'bpmn:UserTask', name: taskName },
      { id: 'end', type: 'bpmn:EndEvent', name: 'End' },
    ],
    flows: [
      { id: 'flow_1', from: 'start', to: 'task_review', kind: 'sequence' },
      { id: 'flow_2', from: 'task_review', to: 'end', kind: 'sequence' },
    ],
  };
}

function context(controller = new AbortController()): SubmitContext {
  return {
    modeler: {} as BpmnModeler,
    signal: controller.signal,
    studioMessageId: 'msg-test',
    model: 'test-model',
    onProgress: () => {},
    holdStatus: () => {},
    releaseStatus: () => {},
    requestConfirmation: async () => true,
    updateMessages: () => {},
    notify: () => {},
  };
}

beforeEach(() => {
  vi.mocked(proposeGraphOps).mockResolvedValue({ needsFullGraph: true });
});

describe('runModel without a diagram', () => {
  it('answers a product question instead of drawing a diagram', async () => {
    vi.mocked(determineIntent).mockResolvedValue('talk');
    vi.mocked(explainRichGraph).mockResolvedValue('DMN is not available yet.');

    const outcome = await runModel(context(), { prompt: 'apakah support DMN?', image: null, baseGraph: null });

    expect(outcome).toEqual({ kind: 'answer', text: 'DMN is not available yet.' });
    expect(determineIntent).toHaveBeenCalledWith('apakah support DMN?', null, 'test-model', expect.anything());
    expect(explainRichGraph).toHaveBeenCalledWith(null, 'apakah support DMN?', 'test-model', expect.anything());
    expect(analyzeRichGraph).not.toHaveBeenCalled();
  });

  it('still generates when the classifier says modify, and answers when it fails', async () => {
    vi.mocked(analyzeRichGraph).mockResolvedValue(graph());
    vi.mocked(determineIntent).mockResolvedValueOnce('modify');
    const first = await runModel(context(), { prompt: 'how about a leave request process?', image: null, baseGraph: null });
    expect(first.kind).toBe('graph');
    vi.mocked(determineIntent).mockRejectedValueOnce(new Error('router down'));
    const second = await runModel(context(), { prompt: 'what if we draw a leave request?', image: null, baseGraph: null });
    // A failed check answers: a wrong answer costs a retry, a wrong edit changes the diagram.
    expect(second.kind).toBe('answer');
  });

  it.each([
    'Describe the purchase order process: the clerk files it, the manager approves',
    'Jelaskan proses cuti: karyawan mengajukan, atasan menyetujui',
    'When both approvals finish, the order ships. Where it fails, escalate.',
    'Buat proses onboarding. Siapa yang menyetujui: HR.',
  ])('generates without the classifier for a described process: %s', async (prompt) => {
    vi.mocked(analyzeRichGraph).mockResolvedValue(graph());
    const outcome = await runModel(context(), { prompt, image: null, baseGraph: null });
    expect(outcome.kind).toBe('graph');
    expect(determineIntent).not.toHaveBeenCalled();
  });

  it.each(['does it support DMN', 'Can I export to PDF', 'apakah bisa pakai Camunda 8', 'is there a form builder?', 'what is this?'])(
    'asks the classifier on an empty canvas for a clear question: %s',
    async (prompt) => {
      vi.mocked(determineIntent).mockResolvedValue('talk');
      vi.mocked(explainRichGraph).mockResolvedValue('Not available yet.');
      const outcome = await runModel(context(), { prompt, image: null, baseGraph: null });
      expect(outcome.kind).toBe('answer');
    },
  );

  it('asks what to draw for a bare prompt on an empty canvas, with no model call', async () => {
    const outcome = await runModel(context(), { prompt: 'buat diagram', image: null, baseGraph: null });
    expect(outcome.kind).toBe('clarify');
    if (outcome.kind === 'clarify') expect(outcome.options).toHaveLength(4);
    expect(analyzeRichGraph).not.toHaveBeenCalled();
    expect(determineIntent).not.toHaveBeenCalled();
  });

  it('asks what to draw when the subject check finds none in a short prompt, and draws when it fails open', async () => {
    vi.mocked(hasProcessSubject).mockResolvedValueOnce(false);
    const asked = await runModel(context(), { prompt: 'bikinin yang bagus', image: null, baseGraph: null });
    expect(asked.kind).toBe('clarify');
    if (asked.kind === 'clarify') expect(asked.options).toHaveLength(4);
    expect(analyzeRichGraph).not.toHaveBeenCalled();

    vi.mocked(analyzeRichGraph).mockResolvedValue(graph());
    vi.mocked(hasProcessSubject).mockResolvedValueOnce(true);
    expect((await runModel(context(), { prompt: 'leave request', image: null, baseGraph: null })).kind).toBe('graph');
  });

  it('skips the subject check for a long prompt, a prompt with digits, a bare one and a non-empty canvas', async () => {
    vi.mocked(analyzeRichGraph).mockResolvedValue(graph());
    vi.mocked(editRichGraph).mockResolvedValue(graph());
    const long = 'tolong buatkan sesuatu yang bagus untuk kebutuhan kami di kantor hari ini';
    await runModel(context(), { prompt: long, image: null, baseGraph: null });
    await runModel(context(), { prompt: 'bikinin 3 langkah', image: null, baseGraph: null });
    await runModel(context(), { prompt: 'buat diagram', image: null, baseGraph: null });
    await runModel(context(), { prompt: 'bikinin yang bagus', image: null, baseGraph: graph() });
    expect(hasProcessSubject).not.toHaveBeenCalled();
  });

  it('skips the subject check for a question on an empty canvas, so it is never answered with "what diagram?"', async () => {
    vi.mocked(hasProcessSubject).mockResolvedValue(false);
    for (const prompt of ['apakah app ini support DMN?', 'does it support DMN', 'what is BPMN?']) {
      const outcome = await runModel(context(), { prompt, image: null, baseGraph: null });
      expect(outcome.kind, prompt).not.toBe('clarify');
    }
    expect(hasProcessSubject).not.toHaveBeenCalled();
    vi.mocked(hasProcessSubject).mockResolvedValue(true);
  });

  it('does not ask about a bare prompt when a diagram is on the canvas or the decisions workspace is open', async () => {
    vi.mocked(editRichGraph).mockResolvedValue(graph());
    vi.mocked(analyzeRichGraph).mockResolvedValue(graph());
    const edit = await runModel(context(), { prompt: 'buat diagram', image: null, baseGraph: graph() });
    expect(edit.kind).not.toBe('clarify');
    const decisions = { workspaceOpen: true, names: [], selectedLabels: [] } as never;
    const inWorkspace = await runModel(context(), { prompt: 'buat diagram', image: null, baseGraph: null, decisions });
    expect(inWorkspace.kind).not.toBe('clarify');
  });

  it('keeps one model call for a plain generate prompt', async () => {
    vi.mocked(analyzeRichGraph).mockResolvedValue(graph());
    const outcome = await runModel(context(), { prompt: 'buat proses cuti karyawan', image: null, baseGraph: null });
    expect(outcome.kind).toBe('graph');
    expect(determineIntent).not.toHaveBeenCalled();
    expect(analyzeRichGraph).toHaveBeenCalledTimes(1);
  });
});

describe('runModel vague prompt on a diagram', () => {
  const vague = { prompt: 'bikin diagram aja', image: null as null };
  const selected = { refs: [{ kind: 'element' as const, id: 'task_review' }], overflow: 0 };

  it('asks what to change with four picks and edits nothing when the check says vague', async () => {
    vi.mocked(isConcreteRequest).mockResolvedValueOnce(false);
    const outcome = await runModel(context(), { ...vague, baseGraph: graph() });
    expect(outcome.kind).toBe('clarify');
    if (outcome.kind === 'clarify') expect(outcome.options).toHaveLength(4);
    expect(editRichGraph).not.toHaveBeenCalled();
    expect(proposeGraphOps).not.toHaveBeenCalled();
  });

  it('edits when the check says concrete, and passes the history tail', async () => {
    vi.mocked(editRichGraph).mockResolvedValue(graph());
    vi.mocked(isConcreteRequest).mockResolvedValueOnce(true);
    vi.mocked(determineIntent).mockResolvedValueOnce('modify');
    const chat: ChatMessage[] = [{ role: 'assistant', display: 'Want an approval step?', payload: 'Want an approval step?' }];
    const outcome = await runModel(context(), { prompt: 'ya, lakukan itu', image: null, baseGraph: graph(), chat });
    expect(outcome.kind).not.toBe('clarify');
    expect(isConcreteRequest).toHaveBeenCalledWith('ya, lakukan itu', 'test-model', expect.objectContaining({ history: ['Assistant: Want an approval step?'] }));
  });

  it('answers an opinion prompt without the concrete check when the classifier says talk', async () => {
    vi.mocked(determineIntent).mockResolvedValueOnce('talk');
    vi.mocked(explainRichGraph).mockResolvedValue('Alurnya sudah cukup jelas.');
    vi.mocked(isConcreteRequest).mockResolvedValue(false);
    const outcome = await runModel(context(), { prompt: 'bagus nggak alurnya', image: null, baseGraph: graph() });
    vi.mocked(isConcreteRequest).mockResolvedValue(true);
    expect(outcome.kind).toBe('answer');
    expect(isConcreteRequest).not.toHaveBeenCalled();
    expect(editRichGraph).not.toHaveBeenCalled();
  });

  it('asks what to change when the classifier says modify and the check says vague', async () => {
    vi.mocked(determineIntent).mockResolvedValueOnce('modify');
    vi.mocked(isConcreteRequest).mockResolvedValueOnce(false);
    const outcome = await runModel(context(), { prompt: 'yang bagus dong', image: null, baseGraph: graph() });
    expect(outcome.kind).toBe('clarify');
    if (outcome.kind === 'clarify') expect(outcome.options).toHaveLength(4);
    expect(editRichGraph).not.toHaveBeenCalled();
  });

  it('keeps a clear edit command off the classifier and on the concrete check', async () => {
    vi.mocked(isConcreteRequest).mockResolvedValueOnce(false);
    const outcome = await runModel(context(), { ...vague, baseGraph: graph() });
    expect(outcome.kind).toBe('clarify');
    expect(determineIntent).not.toHaveBeenCalled();
    expect(isConcreteRequest).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a lone start event', { ...graph(), elements: [{ id: 'start', type: 'bpmn:StartEvent', name: 'Start' }], flows: [] } as RichGraph, undefined, vague.prompt],
    ['a selection', graph(), selected, vague.prompt],
    ['a long prompt', graph(), undefined, 'tolong bikinkan sesuatu yang bagus untuk kebutuhan kami di kantor hari ini'],
    ['digits', graph(), undefined, 'ubah 3 langkah'],
    ['a question', graph(), undefined, 'kenapa ada dua end?'],
    ['a form signal', graph(), undefined, 'bikin form dong'],
  ])('skips the check for %s', async (_name, baseGraph, selection, prompt) => {
    vi.mocked(editRichGraph).mockResolvedValue(graph());
    vi.mocked(routeModelRequest).mockResolvedValue({ intent: 'modify', kind: 'bpmn', decisions: [] } as never);
    vi.mocked(determineIntent).mockResolvedValue('modify');
    vi.mocked(explainRichGraph).mockResolvedValue('answer');
    vi.mocked(isConcreteRequest).mockResolvedValue(false);
    await runModel(context(), { prompt, image: null, baseGraph, selection });
    expect(isConcreteRequest).not.toHaveBeenCalled();
    vi.mocked(isConcreteRequest).mockResolvedValue(true);
  });

  it('skips the check when the decisions or forms workspace is open', async () => {
    vi.mocked(editRichGraph).mockResolvedValue(graph());
    vi.mocked(routeModelRequest).mockResolvedValue({ intent: 'modify', kind: 'bpmn', decisions: [] } as never);
    const decisions = { workspaceOpen: true, names: [], selectedLabels: [] } as never;
    await runModel(context(), { ...vague, baseGraph: graph(), decisions });
    const forms = { openTaskId: 'task_review', fieldIds: [], fieldLabels: [] } as never;
    await runModel(context(), { ...vague, baseGraph: graph(), forms });
    expect(isConcreteRequest).not.toHaveBeenCalled();
  });
});

describe('runModel requirements document gate', () => {
  function noModelCalls() {
    for (const fn of [analyzeRichGraph, analyzeRichGraphFromImage, determineIntent, editRichGraph, explainRichGraph, proposeGraphOps, routeModelRequest]) {
      expect(fn).not.toHaveBeenCalled();
    }
  }

  it('answers "make a PRD" with a reqdoc outcome and no model call', async () => {
    vi.mocked(proposeGraphOps).mockClear();
    expect(await runModel(context(), { prompt: 'make a PRD', image: null, baseGraph: graph() })).toEqual({ kind: 'reqdoc', template: 'prd' });
    expect(await runModel(context(), { prompt: 'buat dokumen SRS', image: null, baseGraph: graph() })).toEqual({ kind: 'reqdoc', template: 'srs' });
    noModelCalls();
  });

  it('tells the user to draw a diagram first when there is none', async () => {
    vi.mocked(proposeGraphOps).mockClear();
    const outcome = await runModel(context(), { prompt: 'make a PRD', image: null, baseGraph: null });
    expect(outcome).toMatchObject({ kind: 'answer', text: expect.stringContaining('diagram') });
    noModelCalls();
  });

  it('skips the gate when an image is attached', async () => {
    vi.mocked(analyzeRichGraphFromImage).mockResolvedValue(graph());
    const outcome = await runModel(context(), {
      prompt: 'make a PRD',
      image: { dataUrl: 'data:image/png;base64,AAAA', mimeType: 'image/png', name: 'a.png' } as never,
      baseGraph: null,
    });
    expect(outcome.kind).not.toBe('reqdoc');
    expect(analyzeRichGraphFromImage).toHaveBeenCalled();
  });
});

describe('runModel', () => {
  it('routes a question through the classifier to explain', async () => {
    vi.mocked(determineIntent).mockResolvedValue('talk');
    vi.mocked(explainRichGraph).mockResolvedValue('The manager approves it.');

    const outcome = await runModel(context(), {
      prompt: 'Who approves the request?',
      image: null,
      baseGraph: graph(),
    });

    expect(outcome).toEqual({ kind: 'answer', text: 'The manager approves it.' });
    expect(determineIntent).toHaveBeenCalledTimes(1);
    expect(editRichGraph).not.toHaveBeenCalled();
    expect(proposeGraphOps).not.toHaveBeenCalled();
  });

  it('sends an edit prompt to editRichGraph once without the classifier', async () => {
    const edited = graph('Approve');
    vi.mocked(editRichGraph).mockResolvedValue(edited);

    const outcome = await runModel(context(), {
      prompt: 'Rename the first task to Approve',
      image: null,
      baseGraph: graph(),
    });

    expect(outcome).toEqual({ kind: 'graph', graph: edited });
    expect(determineIntent).not.toHaveBeenCalled();
    expect(editRichGraph).toHaveBeenCalledTimes(1);
  });

  it('stores the process pool when a full edit adds black boxes next to a pool-less process', async () => {
    const edited: RichGraph = {
      ...graph(),
      process: { id: 'process_1', name: 'Process', kind: 'collaboration' },
      pools: [{ id: 'pool_client', name: 'Client', blackBox: true }],
    };
    vi.mocked(editRichGraph).mockResolvedValue(edited);

    const outcome = await runModel(context(), { prompt: 'add an empty pool named Client', image: null, baseGraph: graph() });

    expect(outcome.kind === 'graph' && outcome.graph.pools).toEqual([
      { id: 'Pool_process_1', name: 'Process' },
      { id: 'pool_client', name: 'Client', blackBox: true },
    ]);
  });

  it('returns cancelled when the abort lands before the model resolves', async () => {
    const controller = new AbortController();
    vi.mocked(editRichGraph).mockImplementation(
      (_graph, _prompt, _model, opts) =>
        new Promise((resolve) => {
          opts?.signal?.addEventListener('abort', () => resolve(graph('Approve')));
        }),
    );

    const pending = runModel(context(controller), {
      prompt: 'Rename the first task to Approve',
      image: null,
      baseGraph: graph(),
    });
    await vi.waitFor(() => expect(editRichGraph).toHaveBeenCalledTimes(1));
    controller.abort();

    expect(await pending).toEqual({ kind: 'cancelled' });
  });

  it('freezes drift outside the scope of a full-graph plan', async () => {
    clearDiagnostics();
    vi.mocked(proposeGraphOps).mockResolvedValue({
      needsFullGraph: true,
      scope: { elements: ['task_review'], containers: false },
    });
    const edited = graph('Approve');
    edited.elements.find((element) => element.id === 'end')!.name = 'Finished';
    vi.mocked(editRichGraph).mockResolvedValue(edited);

    const outcome = await runModel(context(), {
      prompt: 'Rename the first task to Approve',
      image: null,
      baseGraph: graph(),
    });

    if (outcome.kind !== 'graph') throw new Error(`unexpected ${outcome.kind}`);
    const names = outcome.graph.elements.map((element) => element.name);
    expect(names).toEqual(['Start', 'Approve', 'End']);
    expect(outcome.frozen).toBe(1);
    expect(getDiagnostics().some((entry) => entry.message === 'Freeze guard' && entry.detail === 'end')).toBe(true);
  });

  it('does not freeze a full-graph edit without a scope', async () => {
    const edited = graph('Approve');
    edited.elements.find((element) => element.id === 'end')!.name = 'Finished';
    vi.mocked(editRichGraph).mockResolvedValue(edited);

    const outcome = await runModel(context(), {
      prompt: 'Rename the first task to Approve',
      image: null,
      baseGraph: graph(),
    });

    expect(outcome).toEqual({ kind: 'graph', graph: edited });
  });

  it('keeps the canvas name locks of the base graph', async () => {
    const base = graph();
    base.meta.lockedNames = ['task_review'];
    vi.mocked(editRichGraph).mockResolvedValue(graph('Approve'));

    const outcome = await runModel(context(), {
      prompt: 'Rename the first task to Approve',
      image: null,
      baseGraph: base,
    });

    if (outcome.kind !== 'graph') throw new Error(`unexpected ${outcome.kind}`);
    expect(outcome.graph.meta.lockedNames).toEqual(['task_review']);
  });

  it('skips the freeze when it would revert the only change', async () => {
    clearDiagnostics();
    vi.mocked(proposeGraphOps).mockResolvedValue({
      needsFullGraph: true,
      scope: { elements: [], containers: false },
    });
    const edited = graph('Approve');
    vi.mocked(editRichGraph).mockResolvedValue(edited);

    const outcome = await runModel(context(), {
      prompt: 'Rename the first task to Approve',
      image: null,
      baseGraph: graph(),
    });

    expect(outcome).toEqual({ kind: 'graph', graph: edited });
    expect(
      getDiagnostics().some(
        (entry) => entry.level === 'warn' && entry.message === 'Freeze skipped' && entry.detail?.includes('task_review'),
      ),
    ).toBe(true);
  });

  it('keeps the freeze when the in-scope change does not render', async () => {
    vi.mocked(proposeGraphOps).mockResolvedValue({
      needsFullGraph: true,
      scope: { elements: [], containers: true },
    });
    const edited = graph();
    edited.process.goal = 'Ship within a day';
    edited.elements.find((element) => element.id === 'end')!.name = 'Finished';
    vi.mocked(editRichGraph).mockResolvedValue(edited);

    const outcome = await runModel(context(), {
      prompt: 'Set the process goal to ship within a day',
      image: null,
      baseGraph: graph(),
    });

    if (outcome.kind !== 'graph') throw new Error(`unexpected ${outcome.kind}`);
    expect(outcome.graph.process.goal).toBe('Ship within a day');
    expect(outcome.graph.elements.map((element) => element.name)).toEqual(['Start', 'Review', 'End']);
    expect(outcome.frozen).toBe(1);
  });

  it('freezes drift the repair pass adds and recounts', async () => {
    vi.mocked(proposeGraphOps).mockResolvedValue({
      needsFullGraph: true,
      scope: { elements: ['start', 'task_review'], containers: false },
    });
    const edited = graph('Approve');
    // A broken, in-scope start event makes the repair pass run.
    edited.elements[0] = { ...edited.elements[0], eventDefinition: 'link', linkName: 'BROKEN' };
    vi.mocked(editRichGraph).mockResolvedValue(edited);
    const repaired = graph('Approve');
    repaired.elements.find((element) => element.id === 'end')!.name = 'Finished';
    vi.mocked(repairRichGraph).mockResolvedValue(repaired);

    const outcome = await runModel(context(), {
      prompt: 'Rename the first task to Approve',
      image: null,
      baseGraph: graph(),
    });

    expect(repairRichGraph).toHaveBeenCalledTimes(1);
    if (outcome.kind !== 'graph') throw new Error(`unexpected ${outcome.kind}`);
    expect(outcome.graph.elements.map((element) => element.name)).toEqual(['Start', 'Approve', 'End']);
    expect(outcome.frozen).toBe(1);
  });

  it('keeps a repair fix outside the scope when freezing it would block the render', async () => {
    clearDiagnostics();
    vi.mocked(proposeGraphOps).mockResolvedValue({
      needsFullGraph: true,
      scope: { elements: ['task_review'], containers: false },
    });
    // The start event is already broken and outside the scope.
    const broken = (taskName: string) => {
      const value = graph(taskName);
      value.elements[0] = { ...value.elements[0], eventDefinition: 'link', linkName: 'BROKEN' };
      return value;
    };
    vi.mocked(editRichGraph).mockResolvedValue(broken('Approve'));
    const repaired = graph('Approve');
    vi.mocked(repairRichGraph).mockResolvedValue(repaired);

    const outcome = await runModel(context(), {
      prompt: 'Rename the first task to Approve',
      image: null,
      baseGraph: broken('Review'),
    });

    expect(repairRichGraph).toHaveBeenCalledTimes(1);
    expect(outcome).toEqual({ kind: 'graph', graph: repaired });
    expect(
      getDiagnostics().some(
        (entry) =>
          entry.level === 'warn' &&
          entry.message === 'Freeze skipped' &&
          entry.detail === 'repair needed out-of-scope changes: start',
      ),
    ).toBe(true);
  });
  it('returns a clarifying question without editing or repairing anything', async () => {
    vi.mocked(proposeGraphOps).mockResolvedValue({
      clarify: { question: 'Which pool should I rename?', options: ['Customer', 'Supplier'] },
    });

    const outcome = await runModel(context(), {
      prompt: 'rename the pool to Partner',
      image: null,
      baseGraph: graph(),
    });

    expect(outcome).toEqual({
      kind: 'clarify',
      question: 'Which pool should I rename?',
      options: ['Customer', 'Supplier'],
    });
    expect(editRichGraph).not.toHaveBeenCalled();
    expect(repairRichGraph).not.toHaveBeenCalled();
  });

  it('applies a clear ops plan without asking', async () => {
    vi.mocked(proposeGraphOps).mockResolvedValue({
      ops: [{ kind: 'update-element', id: 'task_review', patch: { name: 'Approve' } }],
    });

    const outcome = await runModel(context(), {
      prompt: 'Rename the first task to Approve',
      image: null,
      baseGraph: graph(),
    });

    expect(outcome.kind).toBe('graph');
    expect(editRichGraph).not.toHaveBeenCalled();
  });
});

describe('runModel conversation history', () => {
  const chat: ChatMessage[] = [
    { role: 'user', display: 'What does the timer do?', payload: 'What does the timer do?' },
    { role: 'assistant', display: 'It waits.', payload: 'It waits an hour.' },
  ];
  const lines = ['User: What does the timer do?', 'Assistant: It waits an hour.'];

  it('gives the router a short tail, and explain, ops and full edit the whole block', async () => {
    vi.mocked(determineIntent).mockResolvedValue('talk');
    vi.mocked(explainRichGraph).mockResolvedValue('Because.');
    await runModel(context(), { prompt: 'Why?', image: null, baseGraph: graph(), chat });
    expect(vi.mocked(determineIntent).mock.calls[0][3]).toMatchObject({ history: lines });
    expect(vi.mocked(explainRichGraph).mock.calls[0][3]).toMatchObject({ history: lines });

    vi.mocked(proposeGraphOps).mockResolvedValue({ needsFullGraph: true });
    vi.mocked(editRichGraph).mockResolvedValue(graph('Approve'));
    await runModel(context(), { prompt: 'add that', image: null, baseGraph: graph(), chat });
    expect(vi.mocked(proposeGraphOps).mock.calls[0][3]).toMatchObject({ history: lines });
    expect(vi.mocked(editRichGraph).mock.calls[0][3]).toMatchObject({ history: lines });
  });

  it('sends an empty history without a chat, so the transport falls back to the edit prompts', async () => {
    vi.mocked(editRichGraph).mockResolvedValue(graph('Approve'));
    await runModel(context(), { prompt: 'add that', image: null, baseGraph: graph() });
    expect(vi.mocked(proposeGraphOps).mock.calls[0][3]).toMatchObject({ history: [] });
  });
});

describe('runModel selection', () => {
  const selection = { refs: [{ kind: 'element' as const, id: 'task_review' }], overflow: 0 };

  it('reaches the router, explain, ops and the full-edit fallback', async () => {
    vi.mocked(determineIntent).mockResolvedValue('talk');
    vi.mocked(explainRichGraph).mockResolvedValue('Because.');
    await runModel(context(), { prompt: 'What is this?', image: null, baseGraph: graph(), selection });
    expect(vi.mocked(determineIntent).mock.calls[0][3]).toMatchObject({ selection });
    expect(vi.mocked(explainRichGraph).mock.calls[0][3]).toMatchObject({ selection });

    vi.mocked(proposeGraphOps).mockRejectedValue(new Error('503 upstream'));
    vi.mocked(editRichGraph).mockResolvedValue(graph('Approve'));
    await runModel(context(), { prompt: 'rename this', image: null, baseGraph: graph(), selection });
    expect(vi.mocked(proposeGraphOps).mock.calls[0][3]).toMatchObject({ selection });
    expect(vi.mocked(editRichGraph).mock.calls[0][3]).toMatchObject({ selection });
  });

  it('reaches the full edit the plan asked for', async () => {
    vi.mocked(proposeGraphOps).mockResolvedValue({ needsFullGraph: true });
    vi.mocked(editRichGraph).mockResolvedValue(graph('Approve'));
    await runModel(context(), { prompt: 'rename this', image: null, baseGraph: graph(), selection });
    expect(vi.mocked(editRichGraph).mock.calls[0][3]).toMatchObject({ selection });
  });

  it('is not sent to the analyze, image or repair calls', async () => {
    vi.mocked(analyzeRichGraph).mockResolvedValue(graph());
    await runModel(context(), { prompt: 'buat proses cuti', image: null, baseGraph: null, selection });
    expect(vi.mocked(analyzeRichGraph).mock.calls[0][2]).not.toHaveProperty('selection');

    vi.mocked(analyzeRichGraphFromImage).mockResolvedValue(graph());
    const image = { name: 'a.png', mediaType: 'image/png', dataUrl: 'data:image/png;base64,AA==' } as never;
    await runModel(context(), { prompt: 'model this', image, baseGraph: null, selection });
    expect(vi.mocked(analyzeRichGraphFromImage).mock.calls[0][3]).not.toHaveProperty('selection');

    const broken = graph('Approve');
    broken.elements[0] = { ...broken.elements[0], eventDefinition: 'link', linkName: 'BROKEN' };
    vi.mocked(proposeGraphOps).mockResolvedValue({ needsFullGraph: true });
    vi.mocked(editRichGraph).mockResolvedValue(broken);
    vi.mocked(repairRichGraph).mockResolvedValue(graph('Approve'));
    await runModel(context(), { prompt: 'rename this', image: null, baseGraph: graph(), selection });
    expect(vi.mocked(repairRichGraph).mock.calls[0][4]).not.toHaveProperty('selection');
  });
});

describe('runModel ops fallback diagnostic', () => {
  const edited = graph('Approve');

  const opsFallbacks = () =>
    getDiagnostics()
      .filter((entry) => entry.message === 'Ops fallback')
      .map((entry) => entry.detail?.split(':')[0]);

  // Same outcome and call order whatever the failure: ask for a plan once, then one full edit.
  async function fallBack(base: RichGraph = graph()) {
    clearDiagnostics();
    vi.mocked(editRichGraph).mockResolvedValue(edited);
    const outcome = await runModel(context(), { prompt: 'Rename the first task', image: null, baseGraph: base });
    expect(outcome).toEqual({ kind: 'graph', graph: edited });
    expect(proposeGraphOps).toHaveBeenCalledTimes(1);
    expect(editRichGraph).toHaveBeenCalledTimes(1);
    expect(vi.mocked(proposeGraphOps).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(editRichGraph).mock.invocationCallOrder[0],
    );
    expect(determineIntent).not.toHaveBeenCalled();
    expect(repairRichGraph).not.toHaveBeenCalled();
    return opsFallbacks();
  }

  it('classifies unparseable output as format', async () => {
    vi.mocked(proposeGraphOps).mockImplementation(async () => parseGraphEditPlan('not json at all'));
    expect(await fallBack()).toEqual(['format']);
  });

  it('names the provider and model after the class', async () => {
    vi.mocked(proposeGraphOps).mockImplementation(async () => parseGraphEditPlan('not json at all'));
    await fallBack();
    const [entry] = getDiagnostics().filter((e) => e.message === 'Ops fallback');
    expect(entry.detail).toMatch(/^format: .* \[\w+ test-model\]$/);
  });

  it('classifies a plan without ops as format', async () => {
    vi.mocked(proposeGraphOps).mockResolvedValue({ ops: [] });
    expect(await fallBack()).toEqual(['format']);
  });

  it('classifies an unknown op as apply-unsupported', async () => {
    vi.mocked(proposeGraphOps).mockResolvedValue({
      ops: [{ kind: 'merge-elements', id: 'task_review' } as unknown as EditPlanOp],
    });
    expect(await fallBack()).toEqual(['apply-unsupported']);
  });

  it('classifies a missing target as apply-unsupported', async () => {
    vi.mocked(proposeGraphOps).mockResolvedValue({
      ops: [{ kind: 'update-element', id: 'ghost', patch: { name: 'Approve' } }],
    });
    expect(await fallBack()).toEqual(['apply-unsupported']);
  });

  it('classifies an issue the plan introduced as apply-semantic-new', async () => {
    vi.mocked(proposeGraphOps).mockResolvedValue({
      ops: [
        {
          kind: 'create-element',
          element: { id: 'link_out', type: 'bpmn:IntermediateThrowEvent', name: 'Out', eventDefinition: 'link', linkName: 'BROKEN' },
        },
      ],
    });
    expect(await fallBack()).toEqual(['apply-semantic-new']);
  });

  it('classifies an issue the base graph already had as apply-semantic-preexisting', async () => {
    const base = graph();
    base.elements[0] = { ...base.elements[0], eventDefinition: 'link', linkName: 'BROKEN' };
    vi.mocked(proposeGraphOps).mockResolvedValue({
      ops: [{ kind: 'update-element', id: 'task_review', patch: { name: 'Approve' } }],
    });
    expect(await fallBack(base)).toEqual(['apply-semantic-preexisting']);
  });

  it('classifies a failed ask as provider', async () => {
    vi.mocked(proposeGraphOps).mockRejectedValue(new Error('503 upstream'));
    expect(await fallBack()).toEqual(['provider']);
  });

  it('classifies a failed full edit the plan asked for as full-edit, then retries it as before', async () => {
    clearDiagnostics();
    vi.mocked(proposeGraphOps).mockResolvedValue({ needsFullGraph: true });
    vi.mocked(editRichGraph).mockRejectedValueOnce(new Error('bad json')).mockResolvedValue(edited);
    const outcome = await runModel(context(), { prompt: 'Rename it', image: null, baseGraph: graph() });
    expect(outcome).toEqual({ kind: 'graph', graph: edited });
    expect(editRichGraph).toHaveBeenCalledTimes(2);
    expect(opsFallbacks()).toEqual(['full-edit']);
  });

  it('records nothing when the plan applies, asks for a full graph, or the user cancels', async () => {
    clearDiagnostics();
    vi.mocked(proposeGraphOps).mockResolvedValue({
      ops: [{ kind: 'update-element', id: 'task_review', patch: { name: 'Approve' } }],
    });
    await runModel(context(), { prompt: 'Rename it', image: null, baseGraph: graph() });
    vi.mocked(proposeGraphOps).mockResolvedValue({ needsFullGraph: true });
    vi.mocked(editRichGraph).mockResolvedValue(edited);
    await runModel(context(), { prompt: 'Rename it', image: null, baseGraph: graph() });

    const controller = new AbortController();
    vi.mocked(proposeGraphOps).mockImplementation(async () => {
      controller.abort();
      throw new Error('aborted');
    });
    await expect(
      runModel(context(controller), { prompt: 'Rename it', image: null, baseGraph: graph() }),
    ).rejects.toThrow('aborted');
    expect(opsFallbacks()).toEqual([]);
  });
});

describe('runModel forms and screen context', () => {
  // The router is a plain vi.fn: a reply set by one test must not reach the next.
  beforeEach(() => {
    vi.mocked(routeModelRequest).mockReset();
  });
  const screen = (labels: string[] = ['Reason for leave']): ChatScreen => ({
    diagramName: 'Leave request',
    warnings: ['The branch No has no label.'],
    reviewIds: [],
    forms: {
      forms: {
        task_review: createFormSpec('task_review', {
          fields: labels.map((label, i) => ({
            id: `id${i}`,
            origin: 'ai' as const,
            key: `field${i}`,
            kind: 'text' as const,
            label,
          })),
        }),
      },
    },
  });
  const selection = { refs: [{ kind: 'element' as const, id: 'task_review' }], overflow: 0 };

  it.each(['tambah field email di form ini', 'buatkan form untuk task ini', 'add a field to the form', 'isian apa saja'])(
    'sends a form request to the router, which replaces the classifier, and never straight to the edit path: %s',
    async (prompt) => {
      vi.mocked(routeModelRequest).mockResolvedValue({
        intent: 'talk',
        kind: 'form',
        decisions: [],
        form: { action: 'change', tasks: [], all: false },
      });
      vi.mocked(explainRichGraph).mockResolvedValue('Here are the fields.');
      const outcome = await runModel(context(), { prompt, image: null, baseGraph: graph(), screen: screen() });
      expect(outcome).toEqual({ kind: 'answer', text: 'Here are the fields.', route: 'form' });
      expect(routeModelRequest).toHaveBeenCalledTimes(1);
      expect(determineIntent).not.toHaveBeenCalled();
      expect(proposeGraphOps).not.toHaveBeenCalled();
      expect(editRichGraph).not.toHaveBeenCalled();
    },
  );

  it('carries out a form change request: the selected task goes to the form call, not to the diagram edit', async () => {
    vi.mocked(routeModelRequest).mockResolvedValue({
      intent: 'modify',
      kind: 'form',
      decisions: [],
      form: { action: 'create', tasks: [], all: false },
    });
    const outcome = await runModel(context(), {
      prompt: 'buatkan form untuk task ini',
      image: null,
      baseGraph: graph(),
      selection,
      screen: screen(),
    });
    expect(outcome).toEqual({ kind: 'forms-generate', taskIds: ['task_review'], request: 'buatkan form untuk task ini' });
    expect(determineIntent).not.toHaveBeenCalled();
    expect(editRichGraph).not.toHaveBeenCalled();
    expect(proposeGraphOps).not.toHaveBeenCalled();
  });

  it('still edits when the router says modify for a request that mentions a form', async () => {
    vi.mocked(determineIntent).mockResolvedValue('modify');
    vi.mocked(editRichGraph).mockResolvedValue(graph('Approve'));
    const outcome = await runModel(context(), {
      prompt: 'add a user task to fill the leave form',
      image: null,
      baseGraph: graph(),
      screen: screen(),
    });
    expect(outcome.kind).toBe('graph');
  });

  it('answers instead of editing when the classifier fails on a form request', async () => {
    vi.mocked(determineIntent).mockRejectedValue(new Error('router down'));
    vi.mocked(editRichGraph).mockResolvedValue(graph('Approve'));
    const outcome = await runModel(context(), { prompt: 'rename the form task', image: null, baseGraph: graph() });
    expect(outcome.kind).toBe('answer');
    expect(editRichGraph).not.toHaveBeenCalled();
  });

  it('gives the answer call the screen and forms blocks, with the fields of the selected task', async () => {
    vi.mocked(determineIntent).mockResolvedValue('talk');
    vi.mocked(explainRichGraph).mockResolvedValue('ok');
    await runModel(context(), { prompt: 'list the fields', image: null, baseGraph: graph(), selection, screen: screen() });
    const opts = vi.mocked(explainRichGraph).mock.calls[0]![3]!;
    expect(opts.context).toContain('[SCREEN]\nDiagram name: "Leave request". Engine: none (plain BPMN).');
    expect(opts.context).toContain('Warnings shown to the user: The branch No has no label.');
    expect(opts.context).toContain('[FORMS]');
    expect(opts.context).toContain('- "Review": form, 1 field, written by AI, selected');
    expect(opts.context).toContain('1. "Reason for leave" short text');
    expect(vi.mocked(determineIntent).mock.calls[0]![3]).not.toHaveProperty('context');
  });

  it('sends no context without screen state or without a diagram', async () => {
    vi.mocked(determineIntent).mockResolvedValue('talk');
    vi.mocked(explainRichGraph).mockResolvedValue('ok');
    await runModel(context(), { prompt: 'what is this?', image: null, baseGraph: graph() });
    expect(vi.mocked(explainRichGraph).mock.calls[0]![3]!.context).toBe('');
    await runModel(context(), { prompt: 'does it support DMN?', image: null, baseGraph: null, screen: screen() });
    expect(vi.mocked(explainRichGraph).mock.calls[1]![3]!.context).toBe('');
  });

  it('keeps a form label that looks like an internal term when the reply quotes it', async () => {
    vi.mocked(determineIntent).mockResolvedValue('talk');
    vi.mocked(explainRichGraph).mockResolvedValue('Field 1 is "Rich graph id".');
    const outcome = await runModel(context(), {
      prompt: 'list the fields',
      image: null,
      baseGraph: graph(),
      selection,
      screen: screen(['Rich graph id']),
    });
    expect(outcome).toEqual({ kind: 'answer', text: 'Field 1 is "Rich graph id".' });
    vi.mocked(explainRichGraph).mockResolvedValue('See the Rich graph id.');
    const other = await runModel(context(), { prompt: 'list the fields', image: null, baseGraph: graph(), selection });
    expect(other).toEqual({ kind: 'answer', text: 'See the diagram id.' });
  });
});

describe('runModel decision lanes', () => {
  const laneOfGate = (outcome: Awaited<ReturnType<typeof runModel>>) =>
    outcome.kind === 'graph' ? outcome.graph.elements.find((e) => e.id === 'gw_qa_pass')?.laneId : outcome.kind;

  it('puts a decision of a new diagram in the lane of its step', async () => {
    vi.mocked(analyzeRichGraph).mockResolvedValue(RichGraph.parse(draft));
    const outcome = await runModel(context(), { prompt: draft.meta.originalPrompt, image: null, baseGraph: null });
    expect(laneOfGate(outcome)).toBe('lane_qa');
  });

  it('keeps the lane on an edit', async () => {
    vi.mocked(determineIntent).mockResolvedValue('modify');
    vi.mocked(editRichGraph).mockResolvedValue(RichGraph.parse(draft));
    const outcome = await runModel(context(), {
      prompt: 'add an approval step after the quality check',
      image: null,
      baseGraph: RichGraph.parse(draft),
    });
    expect(laneOfGate(outcome)).toBe('lane_planning');
  });
});

describe('runModel outline of a large new diagram', () => {
  const request = 'draw the whole ready for service process of a telco company until the home is connected';
  const outline = { phases: ['Plan', 'Permit', 'Build', 'Test'], decisions: [{ question: 'Permit granted?', onNo: 'close' }] };
  const asked: ChatMessage = { role: 'assistant', display: 'o', payload: 'o', outline: { request, text: '1. Plan' } };
  const draw = (prompt: string, extra: Partial<Parameters<typeof runModel>[1]> = {}, controller?: AbortController) =>
    runModel(context(controller), { prompt, image: null, baseGraph: null, ...extra });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(determineIntent).mockResolvedValue('modify');
    vi.mocked(outlineNewDiagram).mockResolvedValue(outline);
    vi.mocked(analyzeRichGraph).mockResolvedValue(graph());
    vi.mocked(analyzeRichGraphFromImage).mockResolvedValue(graph());
  });

  it('asks with the outline and draws nothing', async () => {
    const outcome = await draw(request);

    expect(outcome).toMatchObject({
      kind: 'clarify',
      options: ['Draw this', 'Skip, draw now'],
      outline: { request, text: '1. Plan\n2. Permit\n3. Build\n4. Test\n- Permit granted? If no: close' },
    });
    expect((outcome as { question: string }).question).toContain('Permit granted? If no: close');
    expect(analyzeRichGraph).not.toHaveBeenCalled();
  });

  it.each([
    ['Draw this', `${request}\n\n[OUTLINE]\n1. Plan`],
    ['add a survey first', `${request}\n\n[OUTLINE]\n1. Plan\n\n[CHANGES]\nadd a survey first`],
    ['Skip, draw now', request],
  ])('draws once for "%s", past the router and the gates', async (prompt, sent) => {
    const outcome = await draw(prompt, { chat: [asked] });

    // Undo and the edit history name the request, not the pick.
    expect(outcome).toMatchObject({ kind: 'graph', request });
    expect(analyzeRichGraph).toHaveBeenCalledTimes(1);
    expect(vi.mocked(analyzeRichGraph).mock.calls[0]![0]).toBe(sent);
    for (const call of [outlineNewDiagram, determineIntent, hasProcessSubject, routeModelRequest]) expect(call).not.toHaveBeenCalled();
  });

  it('does not ask for a short prompt, over 60 words, an edit, an image or an interview', async () => {
    await draw('draw a leave request process');
    await draw(Array.from({ length: 61 }, () => 'step').join(' '));
    vi.mocked(proposeGraphOps).mockResolvedValue({ needsFullGraph: true });
    vi.mocked(editRichGraph).mockResolvedValue(graph('Approve'));
    await draw('add an approval step after the review step and before the end of the process', { baseGraph: graph() });
    await draw(request, { image: { dataUrl: 'data:image/png;base64,AA==', mediaType: 'image/png' } as never });
    await draw('interview me');

    expect(outlineNewDiagram).not.toHaveBeenCalled();
  });

  it('does not ask while an interview answer draws on the empty canvas', async () => {
    const question: ChatMessage = { role: 'assistant', display: 'q', payload: 'q', interview: { slot: 'start', n: 2 } as never };
    await draw('the customer sends an order through the web shop and then waits for a confirmation', { chat: [question] });

    expect(analyzeRichGraph).toHaveBeenCalledTimes(1);
    expect(outlineNewDiagram).not.toHaveBeenCalled();
  });

  it('does not ask before a diagram that also needs decisions', async () => {
    vi.mocked(routeModelRequest).mockResolvedValue({ intent: 'modify', kind: 'both', decisions: [{ name: 'Discount' }] });

    const outcome = await draw('draw the order approval process with a decision table that sets the customer discount');

    expect(outcome).toMatchObject({ kind: 'graph', chain: [{ name: 'Discount' }] });
    expect(outlineNewDiagram).not.toHaveBeenCalled();
  });

  it('draws when the outline call fails, and nothing when the user cancels it', async () => {
    vi.mocked(outlineNewDiagram).mockResolvedValue(null);
    expect((await draw(request)).kind).toBe('graph');

    vi.mocked(analyzeRichGraph).mockClear();
    const controller = new AbortController();
    vi.mocked(outlineNewDiagram).mockImplementation(async () => {
      controller.abort();
      return null;
    });
    expect(await draw(request, {}, controller)).toEqual({ kind: 'cancelled' });
    expect(analyzeRichGraph).not.toHaveBeenCalled();
  });

  it('repairs a step the draft never reaches with one call, and a sound draft with none', async () => {
    vi.mocked(outlineNewDiagram).mockResolvedValue(null);
    await draw(request);
    expect(repairRichGraph).not.toHaveBeenCalled();

    const cut = graph();
    cut.elements.push({ id: 'task_lost', type: 'bpmn:UserTask', name: 'Lost' });
    cut.flows.push({ id: 'flow_3', from: 'task_lost', to: 'end', kind: 'sequence' });
    vi.mocked(analyzeRichGraph).mockResolvedValue(cut);
    vi.mocked(repairRichGraph).mockResolvedValue(graph('Repaired'));

    const outcome = await draw(request);

    expect(repairRichGraph).toHaveBeenCalledTimes(1);
    expect(vi.mocked(repairRichGraph).mock.calls[0]![1]).toEqual([expect.stringContaining('task_lost has no incoming sequence flow')]);
    expect((outcome as { graph: RichGraph }).graph.description).toBe('Process with Repaired');

    // Two ways out of a step with no gateway: both would run.
    vi.mocked(repairRichGraph).mockClear();
    const split = graph();
    split.elements.push({ id: 'end_no', type: 'bpmn:EndEvent', name: 'Refused' });
    split.flows.push({ id: 'flow_3', from: split.flows.at(-1)!.from, to: 'end_no', kind: 'sequence', label: 'refused' });
    vi.mocked(analyzeRichGraph).mockResolvedValue(split);
    await draw(request);
    expect(vi.mocked(repairRichGraph).mock.calls.map((call) => call[1])).toEqual([[expect.stringContaining('several outgoing sequence flows')]]);
    vi.mocked(analyzeRichGraph).mockResolvedValue(cut);

    // A repair that cannot be drawn is dropped: the draft could be.
    const broken = graph('Broken');
    broken.elements[0] = { ...broken.elements[0]!, eventDefinition: 'link', linkName: 'BROKEN' };
    vi.mocked(repairRichGraph).mockResolvedValue(broken);
    const kept = await draw(request);
    expect((kept as { graph: RichGraph }).graph.elements.map((element) => element.id)).toContain('task_lost');
  });
});

describe('an edit that breaks the flow of a step', () => {
  const flow = (id: string, from: string, to: string, label?: string) => ({ id, from, to, kind: 'sequence' as const, ...(label && { label }) });
  // A check that loops through a fix: "No" leads to the fix, the fix leads back.
  const loop = (): RichGraph => {
    const base = graph();
    base.elements.push(
      { id: 'gw', type: 'bpmn:ExclusiveGateway', name: 'Valid?' },
      { id: 'task_fix', type: 'bpmn:UserTask', name: 'Fix' },
      { id: 'end_no', type: 'bpmn:EndEvent', name: 'Refused' },
    );
    base.flows = [
      flow('f1', 'start', 'task_review'),
      flow('f2', 'task_review', 'gw'),
      flow('f3', 'gw', 'end', 'Yes'),
      flow('f4', 'gw', 'task_fix', 'No'),
      flow('f5', 'task_fix', 'task_review'),
      flow('f6', 'gw', 'end_no', 'Stop'),
    ];
    return base;
  };
  const cutFix = { ops: [{ kind: 'remove-flow', id: 'f4' }] as EditPlanOp[] };
  const edit = (baseGraph = loop()) => runModel(context(), { prompt: 'remove the No flow', image: null, baseGraph });
  const flowIds = (outcome: unknown) => (outcome as { graph: RichGraph }).graph.flows.map((f) => f.id);

  beforeEach(() => {
    vi.mocked(proposeGraphOps).mockReset();
    vi.mocked(repairRichGraph).mockReset();
  });

  it('asks once for a small follow-up edit and applies it', async () => {
    vi.mocked(proposeGraphOps)
      .mockResolvedValueOnce(cutFix)
      .mockResolvedValueOnce({ ops: [{ kind: 'create-flow', flow: flow('f7', 'gw', 'task_fix', 'Fixable') }] as EditPlanOp[] });
    expect(flowIds(await edit())).toContain('f7');
    expect(proposeGraphOps).toHaveBeenCalledTimes(2);
    expect(vi.mocked(proposeGraphOps).mock.calls[1]![1]).toContain('task_fix has no incoming sequence flow');
    expect(repairRichGraph).not.toHaveBeenCalled();
  });

  it('keeps the edit when the follow-up declines, fails, removes a step or mends nothing', async () => {
    const replies = [
      async () => ({ talk: true }),
      async () => Promise.reject(new Error('down')),
      async () => ({ ops: [{ kind: 'remove-flow', id: 'f5' }, { kind: 'remove-element', id: 'task_fix' }] as EditPlanOp[] }),
      async () => ({ ops: [{ kind: 'update-element', id: 'task_fix', patch: { name: 'Mend' } }] as EditPlanOp[] }),
    ];
    for (const reply of replies) {
      vi.mocked(proposeGraphOps).mockReset().mockResolvedValueOnce(cutFix).mockImplementationOnce(reply as never);
      const outcome = await edit();
      expect(proposeGraphOps).toHaveBeenCalledTimes(2);
      expect(flowIds(outcome)).toEqual(['f1', 'f2', 'f3', 'f5', 'f6']);
      expect((outcome as { graph: RichGraph }).graph.elements.find((e) => e.id === 'task_fix')?.name).toBe('Fix');
    }
  });

  it('leaves alone what was broken before the edit', async () => {
    const base = loop();
    base.flows = base.flows.filter((f) => f.id !== 'f4');
    vi.mocked(proposeGraphOps).mockResolvedValue({ ops: [{ kind: 'update-element', id: 'task_review', patch: { name: 'Check' } }] as EditPlanOp[] });
    await edit(base);
    expect(proposeGraphOps).toHaveBeenCalledTimes(1);
  });

  it('applies nothing when the user cancels during the follow-up', async () => {
    const controller = new AbortController();
    vi.mocked(proposeGraphOps).mockResolvedValueOnce(cutFix).mockImplementationOnce(async () => {
      controller.abort();
      return { talk: true };
    });
    expect(await runModel(context(controller), { prompt: 'remove the No flow', image: null, baseGraph: loop() })).toEqual({ kind: 'cancelled' });
  });
});
