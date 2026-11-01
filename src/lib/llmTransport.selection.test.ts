import { beforeEach, describe, expect, it, vi } from 'vitest';

const streamText = vi.hoisted(() => vi.fn());

vi.mock('ai', () => ({ streamText }));
vi.mock('./diagnostics', () => ({ recordDiagnostic: vi.fn() }));
vi.mock('@/lib/providers/buildModelInstance', () => ({
  buildModelInstance: vi.fn(async () => ({})),
}));

import { determineIntent, editRichGraph, explainRichGraph, proposeGraphOps } from './llmTransport';
import type { RichGraph } from './richGraphSchema';
import type { ResolvedSelection } from './selectionContext';
import { useAppStore } from '@/store/useAppStore';

const graph: RichGraph = {
  version: 1,
  description: 'Test',
  meta: {
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    originalPrompt: 'x',
    editHistory: [{ timestamp: '2026-01-01T00:00:00.000Z', prompt: 'old prompt', summary: 's' }],
  },
  process: { id: 'P', name: 'P', kind: 'process' },
  elements: [{ id: 'S', type: 'bpmn:StartEvent', name: 'Start' }],
  flows: [],
};

const selection: ResolvedSelection = { refs: [{ kind: 'element', id: 'S' }], overflow: 0 };
const block = '\n\n[SELECTION]\n- element S "Start"';
const convo = ['User: hi', 'Assistant: hello'];

function reply(text: string) {
  return {
    fullStream: (async function* () {
      yield { type: 'text-delta', text };
    })(),
    finishReason: Promise.resolve('stop'),
    usage: Promise.resolve({ inputTokens: 1, outputTokens: 1, totalTokens: 2 }),
  };
}

type Call = { messages: { content: string }[]; system?: unknown };
const call = () => streamText.mock.calls[0]![0] as Call;
const sent = () => call().messages[0]!.content;

beforeEach(() => {
  streamText.mockReset();
  useAppStore.setState({
    provider: 'openai',
    apiKey: 'test-key',
    isConfigured: true,
    availableModels: [],
    routerBaseUrl: '',
    routerModels: [],
    richGraph: null,
  });
});

describe('[SELECTION] in model calls', () => {
  it('ops: after the history, before the request', async () => {
    streamText.mockResolvedValue(reply('{"needsFullGraph":true}'));
    await proposeGraphOps(graph, 'delete this', undefined, { history: convo, selection });
    expect(sent()).toContain(`\n\n[HISTORY]\nUser: hi\nAssistant: hello${block}\n\n[REQ]\ndelete this`);
  });

  it('edit: after the edit-history fallback, before the request', async () => {
    streamText.mockResolvedValue(reply(JSON.stringify(graph)));
    await editRichGraph(graph, 'delete this', undefined, { selection });
    expect(sent()).toContain(`\n\n[HISTORY]\n- old prompt${block}\n\n[REQ]\ndelete this`);
  });

  it('explain: before the question', async () => {
    streamText.mockResolvedValue(reply('An answer.'));
    await explainRichGraph(graph, 'what is this?', undefined, { history: convo, selection });
    expect(sent()).toContain(`Assistant: hello${block}\n\n[QUESTION]\nwhat is this?`);
  });

  it('intent: before the request, with or without a history tail', async () => {
    streamText.mockResolvedValue(reply('{"intent":"talk"}'));
    await determineIntent('what is this?', graph, undefined, { selection });
    expect(sent()).toMatch(/\}\n\n\[SELECTION\]\n- element S "Start"\n\n\[REQUEST\]\nwhat is this\?$/);
  });

  it('adds nothing without a selection: the request is byte-identical to one that never heard of it', async () => {
    const outputs: string[] = [];
    for (const opts of [{ history: convo }, { history: convo, selection: { refs: [], overflow: 0 } }, { history: convo, selection: undefined }]) {
      streamText.mockReset();
      streamText.mockResolvedValue(reply('{"needsFullGraph":true}'));
      await proposeGraphOps(graph, 'add a step', undefined, opts);
      outputs.push(sent());
    }
    expect(outputs[1]).toBe(outputs[0]);
    expect(outputs[2]).toBe(outputs[0]);
    expect(outputs[0]).not.toContain('SELECTION');
  });

  it('does not change the system prompt', async () => {
    const systemOf = () => {
      const { messages: _messages, ...rest } = call();
      return JSON.stringify(rest);
    };
    streamText.mockResolvedValue(reply('{"needsFullGraph":true}'));
    await proposeGraphOps(graph, 'x', undefined, { selection });
    const withSelection = systemOf();
    streamText.mockReset();
    streamText.mockResolvedValue(reply('{"needsFullGraph":true}'));
    await proposeGraphOps(graph, 'x');
    expect(withSelection).toContain('BPMN');
    expect(systemOf()).toBe(withSelection);
  });

  it('sends no block when there is no diagram', async () => {
    streamText.mockResolvedValue(reply('An answer.'));
    await explainRichGraph(null, 'hi', undefined, { selection });
    expect(sent()).toBe('[STATE]\n(no diagram yet)\n\n[QUESTION]\nhi');
  });
});
