import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDmnStore } from '@/features/dmn/dmnStore';
import { DmnChangeError } from '@/lib/dmn/dmnChangeError';
import { readLink } from '@/lib/dmn/decisionLink';
import { loadDmn, saveDmn } from '@/lib/dmn/dmnStorage';
import type { RichGraph } from '@/lib/richGraphSchema';
import { resetPageState } from '@/lib/workspace';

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

type Picked = { id: string; type: string; name: string };
let picked: Picked[] = [];
const canvas = { clear: vi.fn(), deselect: vi.fn(), select: vi.fn() };
vi.mock('@/features/bpmn/useCanvasSelection', () => ({
  useCanvasSelectionList: () => picked,
  useSelectionActions: () => canvas,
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
  routeModelRequest: vi.fn(),
}));
vi.mock('@/lib/dmn/dmnTransport', () => ({ changeDecisions: vi.fn() }));

const reconcile = vi.hoisted(() => vi.fn());
vi.mock('../submit/reconcileCanvas', () => ({ reconcileCanvas: reconcile }));

import { useChatLogic } from './useChatLogic';
import { useAppStore } from '@/store/useAppStore';
import { changeDecisions } from '@/lib/dmn/dmnTransport';
import { determineIntent, editRichGraph, proposeGraphOps, routeModelRequest } from '@/lib/llmTransport';

const doc = (...ids: string[]) =>
  `<definitions id="d">${ids
    .map((id) => `<decision id="${id}" name="${id}"><decisionTable id="t_${id}"><rule id="Rule_2"/></decisionTable></decision>`)
    .join('')}</definitions>`;
const BEFORE = doc('risk');
const AFTER = doc('risk', 'fresh');

function graph(): RichGraph {
  return {
    version: 1,
    description: 'Process',
    meta: { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', originalPrompt: '', editHistory: [] },
    process: { id: 'process_1', name: 'Process', kind: 'process' },
    elements: [
      { id: 'start', type: 'bpmn:StartEvent', name: 'Start' },
      { id: 'brt', type: 'bpmn:BusinessRuleTask', name: 'Check risk' },
      { id: 'end', type: 'bpmn:EndEvent', name: 'End' },
    ],
    flows: [
      { id: 'f1', from: 'start', to: 'brt', kind: 'sequence' },
      { id: 'f2', from: 'brt', to: 'end', kind: 'sequence' },
    ],
  };
}

const empty = { decisions: [], inputData: [], rules: [], inputs: [], outputs: [] };
const applied = {
  kind: 'applied' as const,
  xml: AFTER,
  summary: 'Added the table.',
  created: [{ kind: 'decision' as const, id: 'fresh', opIndex: 0 }],
  changed: empty,
  removed: [],
  issues: [],
  repairs: [],
  corrected: false,
};
const row = { id: 'Rule_2', kind: 'rule' as const, name: '', decisionName: 'risk', row: 1 };

beforeEach(() => {
  localStorage.clear();
  resetPageState();
  picked = [];
  vi.clearAllMocks();
  reconcile.mockImplementation(async (_ctx: unknown, richGraph: RichGraph | null) => richGraph);
  useAppStore.setState({ provider: 'openai', apiKey: 'sk-test', isConfigured: true, availableModels: [], routerModels: [], richGraph: graph(), bpmnImportWarnings: [] });
  useDmnStore.setState(useDmnStore.getInitialState());
  saveDmn(BEFORE, 'none');
  useDmnStore.getState().reload();
  vi.mocked(proposeGraphOps).mockResolvedValue({ needsFullGraph: true });
  vi.mocked(editRichGraph).mockResolvedValue(graph());
  vi.mocked(routeModelRequest).mockResolvedValue({ intent: 'modify', kind: 'dmn', decisions: [] });
  vi.mocked(changeDecisions).mockResolvedValue(applied);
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

describe('chips in the Decisions workspace', () => {
  it('shows what was picked in dmn-js, and the canvas selection otherwise', async () => {
    picked = [{ id: 'brt', type: 'bpmn:BusinessRuleTask', name: 'Check risk' }];
    const { result } = await mountAndSettle();
    expect(result.current.state.selection).toEqual([{ id: 'brt', label: 'Check risk' }]);
    act(() => {
      useDmnStore.setState({ workspaceOpen: true });
      useDmnStore.getState().setSelected([row]);
    });
    expect(result.current.state.selection).toEqual([{ id: 'Rule_2', label: 'Row 1 · risk' }]);
  });

  it('takes an item out through the editor while the workspace is open, and through the canvas otherwise', async () => {
    const api = { open: vi.fn(), undo: vi.fn(), redo: vi.fn(), flush: vi.fn(async () => null), setDecisionId: vi.fn(), deselect: vi.fn() };
    useDmnStore.setState({ api });
    const { result } = await mountAndSettle();
    result.current.actions.deselect('brt');
    expect(canvas.deselect).toHaveBeenCalledWith('brt');
    expect(api.deselect).not.toHaveBeenCalled();
    act(() => useDmnStore.setState({ workspaceOpen: true }));
    result.current.actions.deselect('Rule_2');
    expect(api.deselect).toHaveBeenCalledWith('Rule_2');
  });
});

describe('sending a request', () => {
  it('makes no router call and touches no decisions for a plain diagram prompt', async () => {
    const { result } = await mountAndSettle();
    await submit(result, 'add a task called Notify');
    expect(routeModelRequest).not.toHaveBeenCalled();
    expect(determineIntent).not.toHaveBeenCalled();
    expect(changeDecisions).not.toHaveBeenCalled();
    expect(loadDmn()?.xml).toBe(BEFORE);
  });

  it('sends the picked rows with the request, ignores the canvas selection, stores the change and offers the table', async () => {
    picked = [{ id: 'brt', type: 'bpmn:BusinessRuleTask', name: 'Check risk' }];
    const { result } = await mountAndSettle();
    act(() => {
      useDmnStore.setState({ workspaceOpen: true });
      useDmnStore.getState().setSelected([row]);
    });
    await submit(result, 'make this row manual review');

    expect(vi.mocked(routeModelRequest).mock.calls[0][2]).toMatchObject({ workspaceOpen: true, selected: ['Row 1 · risk'] });
    expect(vi.mocked(changeDecisions).mock.calls[0][0]).toMatchObject({ xml: BEFORE, selection: ['Rule_2'], request: 'make this row manual review' });
    expect(loadDmn()?.xml).toBe(AFTER);
    const [user, assistant] = result.current.state.messages;
    expect(user).toMatchObject({ role: 'user', selection: ['Row 1 · risk'] });
    expect(assistant).toMatchObject({ role: 'assistant', display: 'Added the table.', openDecision: 'fresh' });
    expect(proposeGraphOps).not.toHaveBeenCalled();
    // The new document replaces what was picked in the old one.
    expect(canvas.clear).not.toHaveBeenCalled();
  });

  it('links a new decision to the one selected Business Rule Task, and clears nothing else', async () => {
    picked = [{ id: 'brt', type: 'bpmn:BusinessRuleTask', name: 'Check risk' }];
    const { result } = await mountAndSettle();
    await submit(result, 'create a decision table for risk');
    expect(vi.mocked(routeModelRequest)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(changeDecisions).mock.calls[0][0].selection).toEqual([]);
    const task = useAppStore.getState().richGraph!.elements.find((e) => e.id === 'brt')!;
    expect(readLink(task, 'none')?.decisionId).toBe('fresh');
    expect(result.current.state.messages.at(-1)?.display).toContain('Linked "Check risk" to the decision.');
  });

  it('shows an error that names the cause in words, offers a retry, and leaves the decisions as they were', async () => {
    vi.mocked(changeDecisions).mockRejectedValue(new DmnChangeError('apply', 'op 3 points at Rule_missing'));
    const { result } = await mountAndSettle();
    act(() => useDmnStore.setState({ workspaceOpen: true }));
    await submit(result, 'change the row');
    expect(result.current.state.error?.message).toContain('nothing was changed');
    expect(result.current.state.error?.message).not.toContain('Rule_missing');
    expect(result.current.state.lastFailedInput).toBe('change the row');
    expect(loadDmn()?.xml).toBe(BEFORE);
  });

  it('asks the question of a clarify reply and changes nothing', async () => {
    vi.mocked(changeDecisions).mockResolvedValue({ kind: 'clarify', question: 'Which limit?', options: ['1000', '5000'], summary: '' });
    const { result } = await mountAndSettle();
    act(() => useDmnStore.setState({ workspaceOpen: true }));
    await submit(result, 'set the limit');
    expect(result.current.state.messages.at(-1)).toMatchObject({ display: 'Which limit?', clarify: { options: ['1000', '5000'] } });
    expect(loadDmn()?.xml).toBe(BEFORE);
  });
});
