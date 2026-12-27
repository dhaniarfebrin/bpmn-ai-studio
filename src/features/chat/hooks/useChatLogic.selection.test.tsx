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
}));

const reconcile = vi.hoisted(() => vi.fn());
vi.mock('../submit/reconcileCanvas', () => ({ reconcileCanvas: reconcile }));

import { useChatLogic } from './useChatLogic';
import { useAppStore } from '@/store/useAppStore';
import { determineIntent, editRichGraph, explainRichGraph, proposeGraphOps } from '@/lib/llmTransport';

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

describe('useChatLogic selection', () => {
  it('shows the canvas selection as chips and deselects through the canvas', async () => {
    picked = [review, { id: 'gw', type: 'bpmn:ExclusiveGateway', name: '' }];
    const { result } = await mountAndSettle();
    expect(result.current.state.selection).toEqual([
      { id: 'task_review', label: 'Review' },
      { id: 'gw', label: 'decision' },
    ]);
    result.current.actions.deselect('gw');
    expect(actions.deselect).toHaveBeenCalledWith('gw');
  });

  it('sends the resolved selection to the model and stores its labels on the user message', async () => {
    picked = [review];
    const { result } = await mountAndSettle();
    await submit(result, 'rename this to Approve');
    expect(vi.mocked(proposeGraphOps).mock.calls[0][3]).toMatchObject({
      selection: { refs: [{ kind: 'element', id: 'task_review' }], overflow: 0 },
    });
    expect(result.current.state.messages[0]).toMatchObject({ role: 'user', selection: ['Review'] });
  });

  it('sends none, and stores none, without a selection', async () => {
    const { result } = await mountAndSettle();
    await submit(result, 'add a step');
    expect(vi.mocked(proposeGraphOps).mock.calls[0][3]?.selection).toBeUndefined();
    expect(result.current.state.messages[0]).not.toHaveProperty('selection');
  });

  it('takes the selection when the request is sent, not when the model is called', async () => {
    picked = [review];
    const { result, rerender } = await mountAndSettle();
    act(() => result.current.actions.setInput('rename this to Approve'));
    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = result.current.actions.onSubmit();
    });
    // The user clicks elsewhere while the request starts.
    picked = [{ id: 'task_notify', type: 'bpmn:Task', name: 'Notify' }];
    rerender();
    await act(async () => {
      await pending;
    });
    expect(vi.mocked(proposeGraphOps).mock.calls[0][3]).toMatchObject({
      selection: { refs: [{ kind: 'element', id: 'task_review' }] },
    });
  });

  it('resolves against the graph the canvas was reconciled into, so a hand-drawn shape counts', async () => {
    const live = graph();
    live.elements.push({ id: 'manual_1', type: 'bpmn:Task', name: 'Drawn' });
    reconcile.mockResolvedValue(live);
    picked = [{ id: 'manual_1', type: 'bpmn:Task', name: 'Drawn' }];
    const { result } = await mountAndSettle();
    await submit(result, 'delete this');
    expect(vi.mocked(proposeGraphOps).mock.calls[0][3]).toMatchObject({
      selection: { refs: [{ kind: 'element', id: 'manual_1' }] },
    });
  });

  it('drops an item the graph does not know', async () => {
    picked = [{ id: 'ghost', type: 'bpmn:Task', name: 'Ghost' }];
    const { result } = await mountAndSettle();
    await submit(result, 'delete this');
    expect(vi.mocked(proposeGraphOps).mock.calls[0][3]).toMatchObject({ selection: { refs: [], overflow: 0 } });
  });

  it('clears the canvas selection after an applied edit', async () => {
    picked = [review];
    const { result } = await mountAndSettle();
    await submit(result, 'rename this to Approve');
    expect(useAppStore.getState().richGraph?.elements.find((e) => e.id === 'task_review')?.name).toBe('Approve');
    expect(actions.clear).toHaveBeenCalledTimes(1);
  });

  it('keeps the selection after an answer, a clarifying question and a failed request', async () => {
    picked = [review];
    const { result } = await mountAndSettle();
    vi.mocked(determineIntent).mockResolvedValue('talk');
    vi.mocked(explainRichGraph).mockResolvedValue('It reviews the request.');
    await submit(result, 'what does this do?');
    expect(actions.clear).not.toHaveBeenCalled();

    vi.mocked(proposeGraphOps).mockResolvedValueOnce({ clarify: { question: 'Which?', options: ['A', 'B'] } });
    await submit(result, 'rename this');
    expect(actions.clear).not.toHaveBeenCalled();

    vi.mocked(proposeGraphOps).mockRejectedValue(new Error('boom'));
    vi.mocked(editRichGraph).mockRejectedValue(new Error('boom'));
    await submit(result, 'rename this again');
    expect(actions.clear).not.toHaveBeenCalled();
  });

  it('gives the router and explain the selection too', async () => {
    picked = [review];
    vi.mocked(determineIntent).mockResolvedValue('talk');
    vi.mocked(explainRichGraph).mockResolvedValue('It reviews the request.');
    const { result } = await mountAndSettle();
    await submit(result, 'what does this do?');
    expect(vi.mocked(determineIntent).mock.calls[0][3]).toMatchObject({ selection: { refs: [{ kind: 'element' }] } });
    expect(vi.mocked(explainRichGraph).mock.calls[0][3]).toMatchObject({ selection: { refs: [{ kind: 'element' }] } });
  });

  it('puts the selected names into the next request history, not the stored payload', async () => {
    picked = [review];
    const { result } = await mountAndSettle();
    await submit(result, 'rename this to Approve');
    picked = [];
    vi.mocked(proposeGraphOps).mockClear();
    // "and undo that" is not a clear edit command, so the classifier judges it first.
    vi.mocked(determineIntent).mockResolvedValue('modify');
    await submit(result, 'and undo that');
    const history = (vi.mocked(proposeGraphOps).mock.calls[0][3] as { history: string[] }).history;
    expect(history[0]).toBe('User: rename this to Approve (selected: Review)');
    expect(result.current.state.messages[0].payload).toBe('rename this to Approve');
  });
});

describe('useChatLogic findings', () => {
  it('applies a card with its own step as the selection, not the one on the canvas', async () => {
    picked = [{ id: 'task_notify', type: 'bpmn:Task', name: 'Notify' }];
    actions.clear.mockClear();
    const { result } = await mountAndSettle();
    vi.mocked(determineIntent).mockResolvedValue('talk');
    vi.mocked(explainRichGraph).mockResolvedValue('FINDING: task_review | No reject path | Rename this step');
    await submit(result, 'check this process?');
    const answer = result.current.state.messages[1];
    expect(answer.findings).toEqual([{ elementId: 'task_review', name: 'Review', problem: 'No reject path', fix: 'Rename this step' }]);
    expect(answer.payload).toBe('1. Review: No reject path Fix: Rename this step');
    expect(result.current.state.completion?.detail).toBe('1 finding(s)');

    vi.mocked(determineIntent).mockResolvedValue('modify');
    await act(async () => {
      await result.current.actions.applyFinding(answer.findings![0]);
    });
    expect(vi.mocked(proposeGraphOps).mock.calls[0][3]).toMatchObject({
      selection: { refs: [{ kind: 'element', id: 'task_review' }] },
    });
    expect(result.current.state.messages[2]).toMatchObject({ role: 'user', display: 'Rename this step', selection: ['Review'] });
    expect(actions.clear).not.toHaveBeenCalled();
  });
});

describe('reset', () => {
  it('clears the chat even when the canvas was already empty', async () => {
    useAppStore.setState({ richGraph: null });
    const { result } = await mountAndSettle();
    vi.mocked(determineIntent).mockResolvedValue('talk');
    vi.mocked(explainRichGraph).mockResolvedValue('Yes, DMN is on the roadmap.');
    await submit(result, 'does it support DMN?');
    expect(result.current.state.messages).toHaveLength(2);

    act(() => useAppStore.getState().clearRichGraph());

    expect(result.current.state.messages).toEqual([]);
    expect(JSON.parse(localStorage.getItem('bpmn-studio.chat.v1') ?? '[]')).toEqual([]);
  });

  it('still clears the chat when a diagram is reset', async () => {
    const { result } = await mountAndSettle();
    await submit(result, 'add a step');
    expect(result.current.state.messages.length).toBeGreaterThan(0);
    act(() => useAppStore.getState().clearRichGraph());
    expect(result.current.state.messages).toEqual([]);
  });
});
