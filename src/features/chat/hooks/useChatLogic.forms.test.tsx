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
  proposeGraphOps: vi.fn(),
  repairRichGraph: vi.fn(),
}));

const reconcile = vi.hoisted(() => vi.fn());
vi.mock('../submit/reconcileCanvas', () => ({ reconcileCanvas: reconcile }));

import { useChatLogic } from './useChatLogic';
import { useAppStore } from '@/store/useAppStore';
import { determineIntent, editRichGraph, explainRichGraph, proposeGraphOps } from '@/lib/llmTransport';
import { saveForm } from '@/lib/forms/formStorage';
import { createFormSpec } from '@/lib/forms/formSpec';
import { useFormsStore } from '@/features/forms/formsStore';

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

  it('sends a form request through the router and changes nothing', async () => {
    seed();
    picked = [review];
    const { result } = await mountAndSettle();
    await submit(result, 'tambah field email di form ini');
    expect(determineIntent).toHaveBeenCalledTimes(1);
    expect(editRichGraph).not.toHaveBeenCalled();
    expect(proposeGraphOps).not.toHaveBeenCalled();
  });
});
