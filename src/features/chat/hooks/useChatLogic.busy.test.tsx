import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RichGraph } from '@/lib/richGraphSchema';

const modeler = {
  importXML: async () => ({}),
  saveXML: async () => ({ xml: '<definitions />' }),
  get: () => {
    throw new Error('no services in tests');
  },
};

vi.mock('@/features/bpmn/BpmnModelerContext', () => ({
  useBpmnModeler: () => ({ getModeler: () => modeler, setBpmnImporter: () => {}, setLayoutTidier: () => {}, setTargetChanger: () => {}, setPlaceholderSyncer: () => {}, setResetSaver: () => {}, setGraphPatcher: () => {} }),
}));

vi.mock('@/features/bpmn/canvasSync', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/bpmn/canvasSync')>()),
  renderToModeler: async () => {},
  buildDiagramXml: async () => ({
    baseXml: '<definitions />',
    xml: '<definitions />',
    laidOut: true,
    warnings: [],
  }),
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

import { useChatLogic } from './useChatLogic';
import { useAppStore } from '@/store/useAppStore';
import { determineIntent, explainRichGraph } from '@/lib/llmTransport';

const graph: RichGraph = {
  version: 1,
  description: 'Process',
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

const busy = () => useAppStore.getState().assistantBusy;

beforeEach(() => {
  localStorage.clear();
  useAppStore.setState({
    provider: 'openai',
    apiKey: 'sk-test',
    isConfigured: true,
    availableModels: [],
    routerModels: [],
    richGraph: graph,
    bpmnImportWarnings: [],
  });
  vi.mocked(determineIntent).mockResolvedValue('talk');
});

afterEach(cleanup);

async function start(explain: (signal?: AbortSignal) => Promise<string>) {
  vi.mocked(explainRichGraph).mockImplementation((_g, _p, _m, opts) => explain(opts?.signal));
  const hook = renderHook(() => useChatLogic());
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  act(() => hook.result.current.actions.setInput('Who approves?'));
  let pending: Promise<void> = Promise.resolve();
  act(() => {
    pending = hook.result.current.actions.onSubmit();
  });
  await vi.waitFor(() => expect(explainRichGraph).toHaveBeenCalledTimes(1));
  return { hook, pending: () => pending };
}

describe('assistantBusy', () => {
  it('is true during a request and false after it succeeds', async () => {
    let finish: (text: string) => void = () => {};
    const { pending } = await start(() => new Promise((resolve) => (finish = resolve)));
    expect(busy()).toBe(true);
    await act(async () => {
      finish('The manager approves it.');
      await pending();
    });
    expect(busy()).toBe(false);
  });

  it('is false again after a cancel', async () => {
    const { hook, pending } = await start(
      (signal) =>
        new Promise((resolve) => signal?.addEventListener('abort', () => resolve('late'))),
    );
    expect(busy()).toBe(true);
    await act(async () => {
      hook.result.current.actions.cancel();
      await pending();
    });
    expect(busy()).toBe(false);
  });

  it('flags the unanswered question as cancelled without adding a chat line', async () => {
    const { hook, pending } = await start(
      (signal) =>
        new Promise((resolve) => signal?.addEventListener('abort', () => resolve('late'))),
    );
    await act(async () => {
      hook.result.current.actions.cancel();
      await pending();
    });
    expect(hook.result.current.state.messages).toEqual([
      { role: 'user', display: 'Who approves?', payload: 'Who approves?', cancelled: true },
    ]);
  });

  it('is false again after an error', async () => {
    let fail: (err: Error) => void = () => {};
    const { hook, pending } = await start(() => new Promise((_, reject) => (fail = reject)));
    expect(busy()).toBe(true);
    await act(async () => {
      fail(new Error('boom'));
      await pending();
    });
    expect(hook.result.current.state.error).not.toBeNull();
    expect(busy()).toBe(false);
  });

  it('holds a prompt while something else, such as Tidy layout, has the assistant', async () => {
    vi.mocked(determineIntent).mockClear();
    const hook = renderHook(() => useChatLogic());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    act(() => hook.result.current.actions.setInput('Who approves?'));
    act(() => useAppStore.getState().setAssistantBusy(true));

    await act(() => hook.result.current.actions.onSubmit());

    expect(determineIntent).not.toHaveBeenCalled();
    expect(hook.result.current.state.messages).toEqual([]);
    expect(hook.result.current.state.input).toBe('Who approves?');
    act(() => useAppStore.getState().setAssistantBusy(false));
  });

  it('is false after the chat unmounts mid-request', async () => {
    const { hook } = await start(() => new Promise(() => {}));
    expect(busy()).toBe(true);
    hook.unmount();
    expect(busy()).toBe(false);
  });
});
