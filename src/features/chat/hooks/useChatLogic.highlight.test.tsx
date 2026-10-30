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
  useBpmnModeler: () => ({ getModeler: () => modeler, setBpmnImporter: () => {}, setLayoutTidier: () => {}, setTargetChanger: () => {}, setPlaceholderSyncer: () => {} }),
}));
vi.mock('@/features/bpmn/canvasSync', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/bpmn/canvasSync')>()),
  renderToModeler: async () => {},
  buildDiagramXml: async () => ({ baseXml: XML, xml: XML, laidOut: true, warnings: [] }),
  fitCanvas: () => {},
  captureCanvasPositions: () => new Map(),
  restoreCanvasPositions: () => {},
}));
vi.mock('@/features/bpmn/highlightChanges', () => ({ highlightChanges: vi.fn() }));
vi.mock('../submit/runModel', () => ({ runModel: vi.fn() }));
vi.mock('../submit/applyResult', () => ({ applyResult: vi.fn() }));

import { useChatLogic } from './useChatLogic';
import { useAppStore } from '@/store/useAppStore';
import { highlightChanges } from '@/features/bpmn/highlightChanges';
import { runModel } from '../submit/runModel';
import { applyResult } from '../submit/applyResult';

const graph: RichGraph = {
  version: 1,
  description: 'Updated the review step',
  meta: {
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    originalPrompt: '',
    editHistory: [],
  },
  process: { id: 'process_1', name: 'Process', kind: 'process' },
  elements: [
    { id: 'start', type: 'bpmn:StartEvent', name: 'Start' },
    { id: 'end', type: 'bpmn:EndEvent', name: 'End' },
  ],
  flows: [{ id: 'flow_1', from: 'start', to: 'end', kind: 'sequence' }],
};

const cleanupHighlight = vi.fn();

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  vi.mocked(highlightChanges).mockReturnValue(cleanupHighlight);
  useAppStore.setState({
    provider: 'openai',
    apiKey: 'sk-test',
    isConfigured: true,
    availableModels: [],
    routerModels: [],
    richGraph: graph,
    bpmnImportWarnings: [],
  });
  // Like the real applyResult: post the model's description as the reply.
  vi.mocked(applyResult).mockImplementation(async (ctx) => {
    ctx.updateMessages((prev) => [
      ...prev,
      { role: 'assistant', display: 'Updated the review step', payload: 'Updated the review step' },
    ]);
    return { kind: 'applied', changedIds: ['start', 'flow_1'], changedSummary: 'Changed: Updated start "Begin"' };
  });
});

afterEach(cleanup);

async function mount() {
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

describe('useChatLogic change highlight', () => {
  it('highlights the changed ids and ends the reply with the summary on its own line', async () => {
    vi.mocked(runModel).mockResolvedValue({ kind: 'graph', graph });
    const { result } = await mount();

    await submit(result, 'Rename start');

    expect(highlightChanges).toHaveBeenCalledWith(modeler, ['start', 'flow_1']);
    const reply = result.current.state.messages.at(-1);
    expect(reply?.display).toBe('Updated the review step\nChanged: Updated start "Begin"');
    // Appending to the reply only touches what the reader sees; applyResult wrote the payload.
    expect(reply?.payload).toBe('Updated the review step');
  });

  it('puts the summary after the freeze note', async () => {
    vi.mocked(runModel).mockResolvedValue({ kind: 'graph', graph, frozen: 2 });
    const { result } = await mount();

    await submit(result, 'Rename start');

    expect(result.current.state.messages.at(-1)?.display).toBe(
      'Updated the review step Kept 2 other item(s) unchanged.\nChanged: Updated start "Begin"',
    );
  });

  it('adds no leading separator when the model gave no description', async () => {
    vi.mocked(applyResult).mockImplementation(async (ctx) => {
      ctx.updateMessages((prev) => [...prev, { role: 'assistant', display: '', payload: '' }]);
      return { kind: 'applied', changedIds: ['start'], changedSummary: 'Changed: Updated start "Begin"' };
    });
    vi.mocked(runModel).mockResolvedValue({ kind: 'graph', graph, frozen: 2 });
    const { result } = await mount();

    await submit(result, 'Rename start');

    expect(result.current.state.messages.at(-1)?.display).toBe(
      'Kept 2 other item(s) unchanged.\nChanged: Updated start "Begin"',
    );
  });

  it('clears the previous highlight when the next prompt starts and on unmount', async () => {
    vi.mocked(runModel).mockResolvedValue({ kind: 'graph', graph });
    const { result, unmount } = await mount();

    await submit(result, 'Rename start');
    expect(cleanupHighlight).not.toHaveBeenCalled();
    await submit(result, 'And again');
    expect(cleanupHighlight).toHaveBeenCalledTimes(1);

    unmount();
    expect(cleanupHighlight).toHaveBeenCalledTimes(2);
  });

  it('adds no summary line and no highlight for an outcome without changes', async () => {
    vi.mocked(runModel).mockResolvedValue({ kind: 'graph', graph });
    vi.mocked(applyResult).mockImplementation(async (ctx) => {
      ctx.updateMessages((prev) => [
        ...prev,
        { role: 'assistant', display: 'Updated the review step', payload: 'Updated the review step' },
      ]);
      return { kind: 'applied', changedIds: [] };
    });
    const { result } = await mount();

    await submit(result, 'Change the description');

    expect(result.current.state.messages.at(-1)?.display).toBe('Updated the review step');
    expect(highlightChanges).not.toHaveBeenCalled();
  });

  it('does not highlight a declined or failed apply', async () => {
    vi.mocked(runModel).mockResolvedValue({ kind: 'graph', graph });
    vi.mocked(applyResult).mockResolvedValue({ kind: 'declined' });
    const { result } = await mount();

    await submit(result, 'Remove everything');

    expect(highlightChanges).not.toHaveBeenCalled();
  });
});
