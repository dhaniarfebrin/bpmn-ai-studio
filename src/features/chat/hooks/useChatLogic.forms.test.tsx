import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RichGraph } from '@/lib/richGraphSchema';

const XML = '<definitions />';
const modeler = {
  importXML: async () => ({}),
  saveXML: async () => ({ xml: XML }),
  get: () => {
    throw new Error('no services in tests');
  },
};

vi.mock('@/features/bpmn/BpmnModelerContext', () => ({
  useBpmnModeler: () => ({
    getModeler: () => modeler,
    setBpmnImporter: () => {},
    setLayoutTidier: () => {},
    setTargetChanger: () => {},
    setPlaceholderSyncer: () => {},
    setResetSaver: () => {},
    setGraphPatcher: () => {},
  }),
}));

// The canvas selection is a variable here; a test changes it and re-renders.
type Picked = { id: string; type: string; name: string };
let picked: Picked[] = [];
const actions = { clear: vi.fn(), deselect: vi.fn(), select: vi.fn() };
vi.mock('@/features/bpmn/useCanvasSelection', () => ({
  useCanvasSelectionList: () => picked,
  useSelectionActions: () => actions,
}));

vi.mock('@/features/bpmn/canvasSync', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/bpmn/canvasSync')>()),
  renderToModeler: async () => {},
  buildDiagramXml: async () => ({ baseXml: XML, xml: XML, laidOut: true, warnings: [] }),
  fitCanvas: () => {},
  captureCanvasPositions: () => new Map(),
  restoreCanvasPositions: () => {},
}));

vi.mock('@/lib/llmTransport', () => ({
  analyzeRichGraph: vi.fn(),
  analyzeRichGraphFromImage: vi.fn(),
  determineIntent: vi.fn(),
  editRichGraph: vi.fn(),
  explainRichGraph: vi.fn(),
  hasProcessSubject: vi.fn(async () => true),
  isConcreteRequest: vi.fn(async () => true),
  proposeGraphOps: vi.fn(),
  repairRichGraph: vi.fn(),
  routeModelRequest: vi.fn(),
}));
vi.mock('@/lib/forms/formEditTransport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/forms/formEditTransport')>()),
  changeForms: vi.fn(),
}));
vi.mock('@/features/forms/formsGenerate', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/forms/formsGenerate')>()),
  startGeneration: vi.fn(),
}));

const reconcile = vi.hoisted(() => vi.fn());
vi.mock('../submit/reconcileCanvas', () => ({ reconcileCanvas: reconcile }));

import { useChatLogic } from './useChatLogic';
import { useAppStore } from '@/store/useAppStore';
import { determineIntent, editRichGraph, explainRichGraph, proposeGraphOps, routeModelRequest } from '@/lib/llmTransport';
import { changeForms, FormChangeError } from '@/lib/forms/formEditTransport';
import { startGeneration } from '@/features/forms/formsGenerate';
import { loadForms, saveForm } from '@/lib/forms/formStorage';
import { createFormSpec } from '@/lib/forms/formSpec';
import { useFormsStore } from '@/features/forms/formsStore';
import { useDmnStore } from '@/features/dmn/dmnStore';
import { loadChatMessages } from '../chatHistoryStorage';

function graph(taskName = 'Review'): RichGraph {
  return {
    version: 1,
    description: `Process with ${taskName}`,
    meta: { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', originalPrompt: '', editHistory: [] },
    process: { id: 'process_1', name: 'Process', kind: 'process' },
    elements: [
      { id: 'start', type: 'bpmn:StartEvent', name: 'Start' },
      { id: 'task_review', type: 'bpmn:UserTask', name: taskName },
      { id: 'task_notify', type: 'bpmn:Task', name: 'Notify' },
      { id: 'end', type: 'bpmn:EndEvent', name: 'End' },
    ],
    flows: [
      { id: 'flow_1', from: 'start', to: 'task_review', kind: 'sequence' },
      { id: 'flow_2', from: 'task_review', to: 'task_notify', kind: 'sequence' },
      { id: 'flow_3', from: 'task_notify', to: 'end', kind: 'sequence' },
    ],
  };
}

const review: Picked = { id: 'task_review', type: 'bpmn:UserTask', name: 'Review' };

beforeEach(() => {
  localStorage.clear();
  picked = [];
  reconcile.mockImplementation(async (_ctx: unknown, richGraph: RichGraph | null) => richGraph);
  useAppStore.setState({
    provider: 'openai',
    apiKey: 'sk-test',
    isConfigured: true,
    availableModels: [],
    routerModels: [],
    richGraph: graph(),
    bpmnImportWarnings: [],
  });
  vi.mocked(proposeGraphOps).mockResolvedValue({ needsFullGraph: true });
  vi.mocked(editRichGraph).mockResolvedValue(graph('Approve'));
  vi.mocked(routeModelRequest).mockReset();
  vi.mocked(determineIntent).mockResolvedValue('talk');
  vi.mocked(explainRichGraph).mockResolvedValue('ok');
  useFormsStore.setState({ review: null });
});

afterEach(cleanup);

async function mountAndSettle() {
  const hook = renderHook(() => useChatLogic());
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return hook;
}

async function submit(result: { current: ReturnType<typeof useChatLogic> }, prompt: string) {
  act(() => result.current.actions.setInput(prompt));
  await act(async () => {
    await result.current.actions.onSubmit();
  });
}

describe('useChatLogic screen and forms context', () => {
  const seed = () =>
    saveForm(
      createFormSpec('task_review', {
        fields: [
          { id: 'a', origin: 'ai', key: 'reason', kind: 'textarea', label: 'Reason for the request', required: true },
        ],
      }),
      'Review',
    );

  it('gives the answer call the stored form of the selected task, the diagram name and the shown warnings', async () => {
    seed();
    picked = [review];
    useAppStore.setState({ bpmnImportWarnings: ['2 items were skipped.'] });
    const { result } = await mountAndSettle();
    await submit(result, 'form nya sudah ada kan? list fields nya?');
    const opts = vi.mocked(explainRichGraph).mock.calls[0]![3]!;
    expect(opts.context).toContain('Diagram name: "Untitled diagram"');
    expect(opts.context).toContain('Warnings shown to the user: 2 items were skipped.');
    expect(opts.context).toContain('- "Review": form, 1 field, written by AI, selected');
    expect(opts.context).toContain('1. "Reason for the request" paragraph, required');
    // The submit still clears the popover.
    expect(useAppStore.getState().bpmnImportWarnings).toEqual([]);
  });

  it('flags a task whose AI draft waits for review, and says "no form" for a task without one', async () => {
    useFormsStore.setState({ review: { order: ['task_review'], results: {}, names: {}, failed: [], skipped: [], issues: [] } });
    const { result } = await mountAndSettle();
    await submit(result, 'which tasks have a form?');
    const context = vi.mocked(explainRichGraph).mock.calls[0]![3]!.context!;
    expect(context).toContain('- "Review": no form, AI draft waiting for review');
  });

  it('sends a form request through the router, which replaces the classifier, and changes the form instead of the diagram', async () => {
    seed();
    picked = [review];
    vi.mocked(routeModelRequest).mockResolvedValue({ intent: 'modify', kind: 'form', decisions: [], form: { action: 'change', tasks: [], all: false } });
    vi.mocked(changeForms).mockResolvedValue(changed());
    const { result } = await mountAndSettle();
    await submit(result, 'tambah field email di form ini');
    expect(routeModelRequest).toHaveBeenCalledTimes(1);
    expect(determineIntent).not.toHaveBeenCalled();
    expect(editRichGraph).not.toHaveBeenCalled();
    expect(proposeGraphOps).not.toHaveBeenCalled();
    expect(vi.mocked(changeForms).mock.calls[0]![0]).toMatchObject({
      request: 'tambah field email di form ini',
      targets: [{ taskId: 'task_review', task: 'Review' }],
    });
    expect(loadForms().forms.task_review!.fields.map((f) => f.key)).toEqual(['reason', 'email']);
    const reply = result.current.state.messages.at(-1)!;
    expect(reply).toMatchObject({ role: 'assistant', display: 'Added Email.', openForm: 'task_review' });
    expect(reply.changes).toEqual([{ kind: 'added', text: 'Added “Email” to “Review”' }]);
    expect(result.current.state.messages[0]).toMatchObject({ selection: ['Review'] });
  });

  it('a short answer to a form question goes back to the router and the form; the turn after it does not', async () => {
    seed();
    const form = { intent: 'modify' as const, kind: 'form' as const, decisions: [], form: { action: 'change' as const, tasks: ['Review'], all: false } };
    vi.mocked(routeModelRequest).mockResolvedValue(form);
    vi.mocked(changeForms).mockResolvedValueOnce({ kind: 'clarify', question: 'Which field?', options: ['Reason'], summary: '' });
    const { result } = await mountAndSettle();
    await submit(result, 'rename the form fields');
    expect(result.current.state.messages.at(-1)).toMatchObject({ display: 'Which field?', route: 'form' });
    expect(routeModelRequest).toHaveBeenCalledTimes(1);

    // No form word, nothing selected: only the previous turn opens the gate.
    vi.mocked(changeForms).mockResolvedValueOnce(changed());
    await submit(result, 'Review');
    expect(routeModelRequest).toHaveBeenCalledTimes(2);
    expect(vi.mocked(routeModelRequest).mock.calls[1]![2]).toMatchObject({ previous: 'form' });
    expect(proposeGraphOps).not.toHaveBeenCalled();
    expect(result.current.state.messages.at(-1)).toMatchObject({ display: 'Added Email.', route: 'form' });
    expect(loadChatMessages().filter((message) => message.role === 'assistant').map((message) => message.route)).toEqual(['form', 'form']);

    // The reply of a form turn is sticky once more, so a short non-edit follow-up is still routed; a diagram edit is not.
    await submit(result, 'add a task called Notify customer');
    expect(routeModelRequest).toHaveBeenCalledTimes(2);
    expect(proposeGraphOps).toHaveBeenCalledTimes(1);
    expect(result.current.state.messages.at(-1)).not.toHaveProperty('route');

    // That diagram turn had no route: the next short message is a plain one again.
    await submit(result, 'Review');
    expect(routeModelRequest).toHaveBeenCalledTimes(2);
  });
});

const rows = {
  a: { id: 'a', origin: 'ai' as const, key: 'reason', kind: 'textarea' as const, label: 'Reason for the request', required: true },
};
const changed = () => {
  const stored = loadForms().forms.task_review!;
  return {
    kind: 'applied' as const,
    forms: [{ ...stored, fields: [...stored.fields, { id: 'new1', origin: 'ai' as const, key: 'email', kind: 'text' as const, label: 'Email' }] }],
    summary: 'Added Email.',
    changes: [{ kind: 'added' as const, taskId: 'task_review', label: 'Email', what: [] }],
    touchedProtected: [],
    newForms: [],
    issues: [],
    repairs: [],
    corrected: false,
  };
};

describe('form workspace as the chat context', () => {
  const open = (selection: string[] = []) =>
    act(() => {
      saveForm(createFormSpec('task_review', { fields: [rows.a] }), 'Review');
      useFormsStore.getState().reloadForms();
      useAppStore.setState({ activeFormTaskId: 'task_review' });
      useFormsStore.setState({ workspaceOpen: true, selection });
    });
  beforeEach(() => {
    useFormsStore.setState({ workspaceOpen: false, selection: [], forms: {}, review: null, gen: null });
    useAppStore.setState({ activeFormTaskId: null, selectedFieldId: null });
    useDmnStore.setState(useDmnStore.getInitialState());
    vi.mocked(routeModelRequest).mockResolvedValue({ intent: 'modify', kind: 'form', decisions: [], form: { action: 'change', tasks: [], all: false } });
  });

  it('shows the picked fields as chips and hides the canvas selection while the workspace is open', async () => {
    picked = [review];
    const { result } = await mountAndSettle();
    expect(result.current.state.selection).toEqual([{ id: 'task_review', label: 'Review' }]);
    open(['a']);
    expect(result.current.state.selection).toEqual([{ id: 'a', label: 'Reason for the request · Review' }]);
    expect(result.current.state.contextHint).toBeUndefined();
    act(() => useFormsStore.setState({ workspaceOpen: false }));
    expect(result.current.state.selection).toEqual([{ id: 'task_review', label: 'Review' }]);
  });

  it('is a hint, not a chip, while nothing is picked, and is gone with a closed workspace', async () => {
    const { result } = await mountAndSettle();
    expect(result.current.state.contextHint).toBeUndefined();
    open();
    expect(result.current.state.selection).toEqual([]);
    expect(result.current.state.contextHint).toBe('Review form');
    act(() => useFormsStore.setState({ workspaceOpen: false }));
    expect(result.current.state.contextHint).toBeUndefined();
  });

  it('gives way to the Decisions workspace when both are open', async () => {
    const { result } = await mountAndSettle();
    open(['a']);
    act(() => useDmnStore.setState({ workspaceOpen: true }));
    expect(result.current.state.selection).toEqual([]);
    expect(result.current.state.contextHint).toBeUndefined();
  });

  it('takes a picked field out of the form selection', async () => {
    const { result } = await mountAndSettle();
    open(['a', 'b']);
    act(() => useAppStore.setState({ selectedFieldId: 'b' }));
    act(() => result.current.actions.deselect('b'));
    expect(useFormsStore.getState().selection).toEqual(['a']);
    expect(useAppStore.getState().selectedFieldId).toBe('a');
    act(() => result.current.actions.deselect('a'));
    expect(useFormsStore.getState().selection).toEqual([]);
    expect(useAppStore.getState().selectedFieldId).toBeNull();
    expect(actions.deselect).not.toHaveBeenCalled();
  });

  it('sends the picked fields and the open form with the request, lists them in the chat, and clears the picks after the change', async () => {
    const { result } = await mountAndSettle();
    open(['a']);
    vi.mocked(changeForms).mockResolvedValue(changed());
    await submit(result, 'jadikan wajib');
    expect(vi.mocked(routeModelRequest).mock.calls[0]![2]).toMatchObject({
      formWorkspace: { open: true, task: 'Review' },
      selected: ['Reason for the request · Review'],
    });
    expect(vi.mocked(changeForms).mock.calls[0]![0]).toMatchObject({ selection: ['a'], focusTaskId: 'task_review' });
    expect(result.current.state.messages[0]).toMatchObject({ selection: ['Reason for the request · Review'] });
    expect(useFormsStore.getState().selection).toEqual([]);
    expect(useFormsStore.getState().forms.task_review!.fields.map((f) => f.key)).toEqual(['reason', 'email']);
  });

  it('does not list the open form as a selection in the chat when nothing is picked', async () => {
    const { result } = await mountAndSettle();
    open();
    vi.mocked(changeForms).mockResolvedValue(changed());
    await submit(result, 'add an email field');
    expect(result.current.state.messages[0]).not.toHaveProperty('selection');
    expect(vi.mocked(changeForms).mock.calls[0]![0]).toMatchObject({ focusTaskId: 'task_review', selection: [] });
  });

  it('keeps the picks when the change is declined', async () => {
    const { result } = await mountAndSettle();
    open(['a']);
    useFormsStore.setState({ review: { order: ['task_x'], results: {}, names: {}, failed: [], skipped: [], issues: [] } });
    await submit(result, 'jadikan wajib');
    expect(changeForms).not.toHaveBeenCalled();
    expect(useFormsStore.getState().selection).toEqual(['a']);
    expect(result.current.state.messages.at(-1)).toMatchObject({ openForm: 'task_x', openFormReview: true });
  });

  it('starts the generator for a create request and posts the Review button', async () => {
    const { result } = await mountAndSettle();
    open();
    saveForm(createFormSpec('task_other'), 'Other');
    vi.mocked(routeModelRequest).mockResolvedValue({ intent: 'modify', kind: 'form', decisions: [], form: { action: 'create', tasks: [], all: false } });
    vi.mocked(startGeneration).mockResolvedValue({ order: ['task_review'], failed: [], skipped: [] });
    await submit(result, 'buatkan form untuk task ini');
    expect(vi.mocked(startGeneration).mock.calls[0]![0]).toMatchObject({
      taskIds: ['task_review'],
      request: 'buatkan form untuk task ini',
      ownBusy: false,
    });
    expect(result.current.state.messages.at(-1)).toMatchObject({ openForm: 'task_review', openFormReview: true });
    expect(changeForms).not.toHaveBeenCalled();
  });

  it('shows a failed change as an error with a retry and leaves the forms as they were', async () => {
    const { result } = await mountAndSettle();
    open(['a']);
    vi.mocked(changeForms).mockRejectedValue(new FormChangeError('apply', 'op 1: notFound'));
    await submit(result, 'jadikan wajib');
    expect(result.current.state.error?.message).toMatch(/did not fit the forms/);
    expect(result.current.state.lastFailedInput).toBe('jadikan wajib');
    expect(loadForms().forms.task_review!.fields).toHaveLength(1);
  });
});
