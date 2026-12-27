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
vi.mock('@/features/bpmn/highlightChanges', () => ({ highlightChanges: vi.fn() }));
vi.mock('@/features/bpmn/reveal', () => ({ captureBefore: vi.fn(), revealChanges: vi.fn() }));
vi.mock('../submit/runModel', () => ({ runModel: vi.fn() }));
vi.mock('../submit/applyResult', () => ({ applyResult: vi.fn() }));

import { useChatLogic } from './useChatLogic';
import { useAppStore } from '@/store/useAppStore';
import { highlightChanges } from '@/features/bpmn/highlightChanges';
import { captureBefore, revealChanges, type RevealOptions } from '@/features/bpmn/reveal';
import { runModel } from '../submit/runModel';
import { applyResult } from '../submit/applyResult';

const graph: RichGraph = {
  version: 1,
  description: 'Drew the process',
  meta: { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', originalPrompt: '', editHistory: [] },
  process: { id: 'process_1', name: 'Process', kind: 'process' },
  elements: [
    { id: 'start', type: 'bpmn:StartEvent', name: 'Start' },
    { id: 'end', type: 'bpmn:EndEvent', name: 'End' },
  ],
  flows: [{ id: 'flow_1', from: 'start', to: 'end', kind: 'sequence' }],
};

const BEFORE = new Map();
let options: RevealOptions | null = null;
const finish = vi.fn();
const cancel = vi.fn();

beforeEach(() => {
  localStorage.clear();
  options = null;
  vi.mocked(captureBefore).mockReturnValue(BEFORE);
  // A reveal that stays playing until the test ends it.
  vi.mocked(revealChanges).mockImplementation((_modeler, opts) => {
    options = opts;
    return { finish, cancel };
  });
  vi.mocked(highlightChanges).mockReturnValue(vi.fn());
  useAppStore.setState({ provider: 'openai', apiKey: 'sk-test', isConfigured: true, availableModels: [], routerModels: [], richGraph: graph, bpmnImportWarnings: [] });
  vi.mocked(runModel).mockResolvedValue({ kind: 'graph', graph });
  // Like the real applyResult: the reply and the completion notice are posted during the apply.
  vi.mocked(applyResult).mockImplementation(async (ctx) => {
    ctx.updateMessages((prev) => [...prev, { role: 'assistant', display: 'Drew the process', payload: 'Drew the process' }]);
    ctx.notify({ kind: 'diagram-generated', title: 'BPMN diagram generated' });
    return { kind: 'applied', changedIds: ['start'] };
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

async function mount() {
  const hook = renderHook(() => useChatLogic());
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return hook;
}

type Hook = Awaited<ReturnType<typeof mount>>['result'];

async function submit(result: Hook, prompt: string) {
  act(() => result.current.actions.setInput(prompt));
  await act(async () => {
    await result.current.actions.onSubmit();
  });
}

const roles = (result: Hook) => result.current.state.messages.map((message) => message.role);

describe('useChatLogic reveal', () => {
  it('holds the reply and the notice while the drawing plays, then posts them and highlights', async () => {
    const { result } = await mount();
    await submit(result, 'Draw it');

    expect(revealChanges).toHaveBeenCalledWith(modeler, expect.objectContaining({ before: BEFORE, changedIds: ['start'], generate: false }));
    expect(roles(result)).toEqual(['user']);
    expect(result.current.state.completion).toBeNull();
    expect(highlightChanges).not.toHaveBeenCalled();

    act(() => options?.onStatus('Drawing Start…'));
    expect(result.current.state.revealStatus).toBe('Drawing Start…');

    act(() => options?.onDone());
    expect(roles(result)).toEqual(['user', 'assistant']);
    expect(result.current.state.messages.at(-1)?.display).toBe('Drew the process');
    expect(result.current.state.completion?.title).toBe('BPMN diagram generated');
    expect(result.current.state.revealStatus).toBeNull();
    expect(highlightChanges).toHaveBeenCalledWith(modeler, ['start']);
  });

  it('posts the freeze note after the reply, once the drawing is done', async () => {
    vi.mocked(runModel).mockResolvedValue({ kind: 'graph', graph, frozen: 2 });
    const { result } = await mount();
    await submit(result, 'Draw it');
    act(() => options?.onDone());
    expect(result.current.state.messages.at(-1)?.display).toBe('Drew the process Kept 2 other item(s) unchanged.');
  });

  it('skipReveal ends the run through the handle', async () => {
    const { result } = await mount();
    await submit(result, 'Draw it');
    act(() => result.current.actions.skipReveal());
    expect(finish).toHaveBeenCalledTimes(1);
  });

  it('a new request ends the running reveal first, so the held reply comes before the new message', async () => {
    const { result } = await mount();
    await submit(result, 'Draw it');
    expect(roles(result)).toEqual(['user']);
    await submit(result, 'And again');
    expect(cancel).toHaveBeenCalledTimes(1);
    // The second reply waits for the second drawing.
    expect(result.current.state.messages.map((message) => message.display)).toEqual(['Draw it', 'Drew the process', 'And again']);
    act(() => options?.onDone());
    expect(result.current.state.messages.map((message) => message.display)).toEqual(['Draw it', 'Drew the process', 'And again', 'Drew the process']);
    // The cancelled reveal added no highlight; the second one did.
    expect(highlightChanges).toHaveBeenCalledTimes(1);
  });

  it('unmount cancels the reveal', async () => {
    const { result, unmount } = await mount();
    await submit(result, 'Draw it');
    unmount();
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('does not wait for a drawing when nothing plays: the reply is posted at once', async () => {
    vi.mocked(revealChanges).mockImplementation((_modeler, opts) => {
      opts.onDone();
      return null;
    });
    const { result } = await mount();
    await submit(result, 'Draw it');
    expect(roles(result)).toEqual(['user', 'assistant']);
    expect(highlightChanges).toHaveBeenCalledWith(modeler, ['start']);
  });

  it('plays nothing and posts the message at once for a declined apply', async () => {
    vi.mocked(applyResult).mockImplementation(async (ctx) => {
      ctx.updateMessages((prev) => [...prev, { role: 'assistant', display: 'Kept the diagram', payload: 'x' }]);
      return { kind: 'declined' };
    });
    const { result } = await mount();
    await submit(result, 'Remove everything');
    expect(revealChanges).not.toHaveBeenCalled();
    expect(roles(result)).toEqual(['user', 'assistant']);
  });

  it('does not keep the reply behind the gate when the apply throws', async () => {
    vi.mocked(applyResult).mockImplementation(async (ctx) => {
      ctx.updateMessages((prev) => [...prev, { role: 'assistant', display: 'partial', payload: 'x' }]);
      throw new Error('boom');
    });
    const { result } = await mount();
    await submit(result, 'Draw it');
    expect(roles(result)).toEqual(['user', 'assistant']);
    expect(result.current.state.error).not.toBeNull();
  });
});
