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

vi.mock('@/features/bpmn/useCanvasSelection', () => ({
  useCanvasSelectionList: () => [],
  useSelectionActions: () => ({ clear: vi.fn(), deselect: vi.fn(), select: vi.fn() }),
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

vi.mock('../submit/reconcileCanvas', () => ({
  reconcileCanvas: async (_ctx: unknown, richGraph: RichGraph | null) => richGraph,
}));

import { useChatLogic } from './useChatLogic';
import { useAppStore } from '@/store/useAppStore';
import { saveChatMessages } from '../chatHistoryStorage';

function graph(): RichGraph {
  return {
    version: 1,
    description: 'Process',
    meta: { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', originalPrompt: '', editHistory: [] },
    process: { id: 'process_1', name: 'Process', kind: 'process' },
    elements: [
      { id: 'start', type: 'bpmn:StartEvent', name: 'Start' },
      { id: 'end', type: 'bpmn:EndEvent', name: 'End' },
    ],
    flows: [{ id: 'flow_1', from: 'start', to: 'end', kind: 'sequence' }],
  };
}

beforeEach(() => {
  localStorage.clear();
  useAppStore.setState({
    provider: 'openai',
    apiKey: 'sk-test',
    isConfigured: true,
    availableModels: [],
    routerModels: [],
    richGraph: graph(),
    bpmnImportWarnings: [],
  });
});

afterEach(cleanup);

async function mountWithHistory() {
  saveChatMessages([{ role: 'assistant', display: 'Loaded', payload: 'Loaded' }]);
  const hook = renderHook(() => useChatLogic());
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return hook;
}

describe('useChatLogic when the graph goes away', () => {
  it('keeps the chat history when the graph is dropped by a restore to an empty canvas', async () => {
    const { result } = await mountWithHistory();
    expect(result.current.state.messages).toHaveLength(1);
    act(() => useAppStore.getState().dropRichGraph());
    expect(result.current.state.messages).toHaveLength(1);
  });

  it('still wipes the chat history on a reset', async () => {
    const { result } = await mountWithHistory();
    act(() => useAppStore.getState().clearRichGraph());
    expect(result.current.state.messages).toEqual([]);
  });
});
