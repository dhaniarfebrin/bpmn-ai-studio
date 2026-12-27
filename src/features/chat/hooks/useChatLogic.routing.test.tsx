import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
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
  hasProcessSubject: vi.fn(async () => true),
  interviewQuestion: vi.fn(async () => null),
  isConcreteRequest: vi.fn(async () => true),
  proposeGraphOps: vi.fn(),
  repairRichGraph: vi.fn(),
}));

import { useChatLogic } from './useChatLogic';
import { useAppStore } from '@/store/useAppStore';
import { useFormsStore } from '@/features/forms/formsStore';
import { saveChatMessages } from '../chatHistoryStorage';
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

  describe('answer draft', () => {
    // The answer call stays open until the test ends or fails it.
    function openAnswer() {
      vi.mocked(determineIntent).mockResolvedValue('talk');
      const call: { end: (reply: string) => void; fail: (error: Error) => void } = { end: () => {}, fail: () => {} };
      vi.mocked(explainRichGraph).mockImplementation(
        (_graph, _question, _model, opts) =>
          new Promise((resolve, reject) => {
            call.end = resolve;
            call.fail = reject;
            opts?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
            opts?.onText?.('The manager approves it');
          }),
      );
      return call;
    }

    async function start() {
      const renders: { draft: string; messages: number }[] = [];
      const hook = renderHook(() => {
        const logic = useChatLogic();
        renders.push({ draft: logic.state.draft, messages: logic.state.messages.length });
        return logic;
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      act(() => hook.result.current.actions.setInput('Who approves the request?'));
      let pending: Promise<void> = Promise.resolve();
      act(() => {
        pending = hook.result.current.actions.onSubmit();
      });
      await waitFor(() => expect(hook.result.current.state.draft).toBe('The manager approves'));
      expect(localStorage.getItem('bpmn-studio.chat.v1')).not.toContain('The manager');
      return { ...hook, renders, pending };
    }

    it('shows the draft, then replaces it with the reply in one render', async () => {
      const call = openAnswer();
      const { result, renders, pending } = await start();
      await act(async () => {
        call.end('The manager approves it.');
        await pending;
      });
      expect(result.current.state.draft).toBe('');
      expect(result.current.state.messages.map((m) => m.display)).toEqual(['Who approves the request?', 'The manager approves it.']);
      expect(renders.filter((render) => render.draft && render.messages > 1)).toEqual([]);
    });

    it('drops the draft on Stop and keeps only the cancelled question', async () => {
      openAnswer();
      const { result, pending } = await start();
      await act(async () => {
        result.current.actions.cancel();
        await pending;
      });
      expect(result.current.state.draft).toBe('');
      expect(result.current.state.messages).toMatchObject([{ role: 'user', cancelled: true }]);
      expect(localStorage.getItem('bpmn-studio.chat.v1')).not.toContain('The manager');
    });

    it('drops the draft when the answer fails halfway', async () => {
      const call = openAnswer();
      const { result, pending } = await start();
      await act(async () => {
        call.fail(new Error('stream broke'));
        await pending;
      });
      expect(result.current.state.draft).toBe('');
      expect(result.current.state.messages.map((m) => m.role)).toEqual(['user']);
      expect(result.current.state.error).not.toBeNull();
      expect(localStorage.getItem('bpmn-studio.chat.v1')).not.toContain('The manager');
    });
  });

  it('sends an edit prompt to editRichGraph once and skips the classifier', async () => {
    vi.mocked(editRichGraph).mockResolvedValue(graph('Approve'));
    const { result } = await mountAndSettle();

    await submit(result, 'Rename the first task to Approve');

    expect(determineIntent).not.toHaveBeenCalled();
    expect(editRichGraph).toHaveBeenCalledTimes(1);
    const stored = useAppStore.getState().richGraph;
    expect(stored?.elements.find((e) => e.id === 'task_review')?.name).toBe('Approve');
    expect(stored?.meta.editHistory.at(-1)?.prompt).toBe('Rename the first task to Approve');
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

    act(() => result.current.actions.setInput('Rename the first task to Approve'));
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
      clarify: { question: 'Which task should I rename?', options: ['Approval', 'Notify'] },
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
      clarify: { prompt: 'Rename the task to Approve', options: ['Approval', 'Notify'] },
    });

    const focus = vi.fn();
    await act(async () => {
      await result.current.actions.pickOption('Rename the task to Approve', 'Approval', focus);
    });
    expect(focus).toHaveBeenCalledTimes(1);

    expect(vi.mocked(proposeGraphOps).mock.calls.at(-1)?.[1]).toBe('Rename the task to Approve — Approval');
    expect(result.current.state.messages[2]).toMatchObject({
      role: 'user',
      display: 'Rename the task to Approve — Approval',
    });
    expect(useAppStore.getState().richGraph?.elements.find((e) => e.id === 'task_review')?.name).toBe('Approve');
  });

  it('sends only the option when the question has no prompt (an interview pick)', async () => {
    vi.mocked(determineIntent).mockResolvedValue('modify');
    vi.mocked(proposeGraphOps).mockResolvedValue({ needsFullGraph: true });
    vi.mocked(editRichGraph).mockResolvedValue(graph('Approve'));
    const { result } = await mountAndSettle();
    await act(async () => {
      await result.current.actions.pickOption('', 'Rename the task to Approve');
    });
    expect(result.current.state.messages[0]).toMatchObject({ role: 'user', display: 'Rename the task to Approve' });
  });

  it('gives the next edit the question, the explain answer and its own clarify question as [HISTORY]', async () => {
    // The question is answered; the typed reply "the first one" goes through the classifier too and is a modify.
    vi.mocked(determineIntent).mockResolvedValueOnce('talk').mockResolvedValue('modify');
    vi.mocked(explainRichGraph).mockResolvedValue('The manager approves it.');
    vi.mocked(proposeGraphOps).mockResolvedValueOnce({
      clarify: { question: 'Which task should I rename?', options: ['Approval', 'Notify'] },
    });
    vi.mocked(editRichGraph).mockResolvedValue(graph('Approve'));
    const { result } = await mountAndSettle();

    // Nothing to refer to yet: the first call carries no conversation.
    await submit(result, 'Who approves the request?');
    expect(vi.mocked(explainRichGraph).mock.calls[0][3]).toMatchObject({ history: [] });

    await submit(result, 'add that');
    expect(vi.mocked(proposeGraphOps).mock.calls[0][3]).toMatchObject({
      history: ['User: Who approves the request?', 'Assistant: The manager approves it.'],
    });
    // The reader still sees the plain question; the model also gets its options.
    expect(result.current.state.messages[3]).toMatchObject({
      role: 'assistant',
      display: 'Which task should I rename?',
      payload: 'Asked: Which task should I rename? Options: Approval | Notify',
    });

    await submit(result, 'the first one');
    expect(vi.mocked(proposeGraphOps).mock.calls[1][3]).toMatchObject({
      history: [
        'User: Who approves the request?',
        'Assistant: The manager approves it.',
        'User: add that',
        'Assistant: Asked: Which task should I rename? Options: Approval | Notify',
      ],
    });
  });
});

describe('useChatLogic interview', () => {
  const question = { role: 'assistant' as const, display: 'What happens next?', payload: 'What happens next?', interview: { slot: 'next' as const, n: 4 } };

  it('asks the same question again when the answer applies a removal the user declines', async () => {
    saveChatMessages([question]);
    const without = graph();
    // Two of four elements gone is above the 30 % gate, so the review dialog opens even with skipReview.
    without.elements = without.elements.filter((element) => element.id === 'start' || element.id === 'end');
    without.flows = [{ id: 'flow_1', from: 'start', to: 'end', kind: 'sequence' }];
    vi.mocked(editRichGraph).mockResolvedValue(without);
    const { result } = await mountAndSettle();
    act(() => result.current.actions.setInput('Remove notify'));
    let done: Promise<void> | undefined;
    act(() => {
      done = result.current.actions.onSubmit();
    });
    await vi.waitFor(() => expect(result.current.state.confirmRequest).not.toBeNull());
    await act(async () => {
      result.current.actions.resolveConfirmation(false);
      await done;
    });
    const messages = result.current.state.messages;
    expect(messages.at(-1)).toMatchObject({ role: 'assistant', display: 'What happens next?', interview: { slot: 'next', n: 4 } });
    expect(messages.at(-2)).toMatchObject({ role: 'assistant' });
    expect(useAppStore.getState().richGraph).toBe(initial);
  });

  it('holds the forms offer while the question is the last message or a reply is loading, and frees it once the user moved on', async () => {
    saveChatMessages([question]);
    const { result } = await mountAndSettle();
    expect(useFormsStore.getState().offerHeld).toBe(true);
    // The answer is posted but no new interview message follows: the interview is not waiting any more.
    vi.mocked(determineIntent).mockResolvedValue('talk');
    vi.mocked(explainRichGraph).mockResolvedValue('Because.');
    await submit(result, 'Why is that?');
    expect(useFormsStore.getState().offerHeld).toBe(false);
  });
});
