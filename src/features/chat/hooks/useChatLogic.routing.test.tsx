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
  }),
}));

// bpmn-js cannot render in jsdom; the canvas is a fixed XML string here.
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
  proposeGraphOps: vi.fn(),
  repairRichGraph: vi.fn(),
}));

import { useChatLogic } from './useChatLogic';
import { useAppStore } from '@/store/useAppStore';
import {
  determineIntent,
  editRichGraph,
  explainRichGraph,
  proposeGraphOps,
} from '@/lib/llmTransport';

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
      { id: 'task_notify', type: 'bpmn:Task', name: 'Notify' },
      { id: 'end', type: 'bpmn:EndEvent', name: 'End' },
    ],
    // Four elements keep a one-element rename below the structural review gate.
    flows: [
      { id: 'flow_1', from: 'start', to: 'task_review', kind: 'sequence' },
      { id: 'flow_2', from: 'task_review', to: 'task_notify', kind: 'sequence' },
      { id: 'flow_3', from: 'task_notify', to: 'end', kind: 'sequence' },
    ],
  };
}

let initial: RichGraph;

beforeEach(() => {
  localStorage.clear();
  initial = graph();
  useAppStore.setState({
    provider: 'openai',
    apiKey: 'sk-test',
    isConfigured: true,
    availableModels: [],
    routerModels: [],
    richGraph: initial,
    bpmnImportWarnings: [],
  });
  vi.mocked(proposeGraphOps).mockResolvedValue({ needsFullGraph: true });
});

afterEach(cleanup);

async function mountAndSettle() {
  const hook = renderHook(() => useChatLogic());
  // Let the boot render record the app-written baseline XML.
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

describe('useChatLogic routing', () => {
  it('routes a question through the classifier to explain without changing the graph', async () => {
    vi.mocked(determineIntent).mockResolvedValue('talk');
    vi.mocked(explainRichGraph).mockResolvedValue('The manager approves it.');
    const { result } = await mountAndSettle();

    await submit(result, 'Who approves the request?');

    expect(determineIntent).toHaveBeenCalledTimes(1);
    expect(explainRichGraph).toHaveBeenCalledTimes(1);
    expect(editRichGraph).not.toHaveBeenCalled();
    expect(proposeGraphOps).not.toHaveBeenCalled();
    expect(useAppStore.getState().richGraph).toBe(initial);
    expect(result.current.state.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(result.current.state.messages[1].display).toBe('The manager approves it.');
    expect(result.current.state.error).toBeNull();
    expect(result.current.state.renderError).toBeNull();
  });

  it('sends an edit prompt to editRichGraph once and skips the classifier', async () => {
    vi.mocked(editRichGraph).mockResolvedValue(graph('Approve'));
    const { result } = await mountAndSettle();

    await submit(result, 'Rename the review task to Approve');

    expect(determineIntent).not.toHaveBeenCalled();
    expect(editRichGraph).toHaveBeenCalledTimes(1);
    const stored = useAppStore.getState().richGraph;
    expect(stored?.elements.find((e) => e.id === 'task_review')?.name).toBe('Approve');
    expect(stored?.meta.editHistory.at(-1)?.prompt).toBe('Rename the review task to Approve');
    expect(result.current.state.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(result.current.state.error).toBeNull();
    expect(result.current.state.renderError).toBeNull();
  });

  it('applies nothing and reports no error when cancelled before the model resolves', async () => {
    vi.mocked(editRichGraph).mockImplementation(
      (_graph, _prompt, _model, opts) =>
        new Promise((resolve) => {
          // The model answers only after the cancel, like a late stream end.
          opts?.signal?.addEventListener('abort', () => resolve(graph('Approve')));
        }),
    );
    const { result } = await mountAndSettle();

    act(() => result.current.actions.setInput('Rename the review task to Approve'));
    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = result.current.actions.onSubmit();
    });
    await vi.waitFor(() => expect(editRichGraph).toHaveBeenCalledTimes(1));
    await act(async () => {
      result.current.actions.cancel();
      await pending;
    });

    expect(useAppStore.getState().richGraph).toBe(initial);
    expect(result.current.state.messages.map((m) => m.role)).toEqual(['user']);
    expect(result.current.state.error).toBeNull();
    expect(result.current.state.renderError).toBeNull();
    expect(result.current.state.lastFailedInput).toBeNull();
    expect(result.current.state.isLoading).toBe(false);
    expect(result.current.state.snapshotCount).toBe(0);
  });
  it('asks a clarifying question without changing the graph, then sends the picked option', async () => {
    vi.mocked(proposeGraphOps).mockResolvedValueOnce({
      clarify: { question: 'Which task should I rename?', options: ['Review', 'Notify'] },
    });
    vi.mocked(editRichGraph).mockResolvedValue(graph('Approve'));
    const { result } = await mountAndSettle();

    await submit(result, 'Rename the task to Approve');

    expect(editRichGraph).not.toHaveBeenCalled();
    expect(useAppStore.getState().richGraph).toBe(initial);
    expect(result.current.state.snapshotCount).toBe(0);
    expect(result.current.state.error).toBeNull();
    expect(result.current.state.renderError).toBeNull();
    expect(result.current.state.lastFailedInput).toBeNull();
    expect(result.current.state.isLoading).toBe(false);
    const asked = result.current.state.messages[1];
    expect(asked).toMatchObject({
      role: 'assistant',
      display: 'Which task should I rename?',
      clarify: { prompt: 'Rename the task to Approve', options: ['Review', 'Notify'] },
    });

    const focus = vi.fn();
    await act(async () => {
      await result.current.actions.pickOption('Rename the task to Approve', 'Review', focus);
    });
    expect(focus).toHaveBeenCalledTimes(1);

    expect(vi.mocked(proposeGraphOps).mock.calls.at(-1)?.[1]).toBe('Rename the task to Approve — Review');
    expect(result.current.state.messages[2]).toMatchObject({
      role: 'user',
      display: 'Rename the task to Approve — Review',
    });
    expect(useAppStore.getState().richGraph?.elements.find((e) => e.id === 'task_review')?.name).toBe('Approve');
  });
});
