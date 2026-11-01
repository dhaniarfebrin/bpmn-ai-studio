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
    editHistory: [],
  },
  process: { id: 'P', name: 'P', kind: 'process' },
  elements: [{ id: 'S', type: 'bpmn:StartEvent', name: 'Start' }],
  flows: [],
};

const selection: ResolvedSelection = { refs: [{ kind: 'element', id: 'S' }], overflow: 0 };
const context = '[SCREEN]\nDiagram name: "D". Engine: none (plain BPMN).\n\n[FORMS]\n- "A": no form';

function reply(text: string) {
  return {
    fullStream: (async function* () {
      yield { type: 'text-delta', text };
    })(),
    finishReason: Promise.resolve('stop'),
    usage: Promise.resolve({ inputTokens: 1, outputTokens: 1, totalTokens: 2 }),
  };
}

type Call = { messages: { content: string }[] };
const sent = () => (streamText.mock.calls[0]![0] as Call).messages[0]!.content;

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

describe('[SCREEN] and [FORMS] in the answer call', () => {
  it('come after the selection and before the question', async () => {
    streamText.mockResolvedValue(reply('An answer.'));
    await explainRichGraph(graph, 'list the fields', undefined, { history: ['User: hi'], selection, context });
    expect(sent()).toContain(`[SELECTION]\n- element S "Start"\n\n${context}\n\n[QUESTION]\nlist the fields`);
    expect(sent().indexOf('[HISTORY]')).toBeLessThan(sent().indexOf('[SELECTION]'));
  });

  it('are absent when the context is empty: the request is the same as without it', async () => {
    streamText.mockResolvedValue(reply('An answer.'));
    await explainRichGraph(graph, 'q', undefined, { selection });
    const without = sent();
    streamText.mockReset();
    streamText.mockResolvedValue(reply('An answer.'));
    await explainRichGraph(graph, 'q', undefined, { selection, context: '' });
    expect(sent()).toBe(without);
    expect(without).not.toContain('[SCREEN]');
    expect(without).not.toContain('[FORMS]');
  });

  it('are not part of the router, ops or edit calls', async () => {
    const opts = { context } as never;
    streamText.mockResolvedValue(reply('{"intent":"talk"}'));
    await determineIntent('what?', graph, undefined, opts);
    expect(sent()).not.toContain('[FORMS]');
    streamText.mockReset();
    streamText.mockResolvedValue(reply('{"needsFullGraph":true}'));
    await proposeGraphOps(graph, 'x', undefined, opts);
    expect(sent()).not.toContain('[FORMS]');
    streamText.mockReset();
    streamText.mockResolvedValue(reply(JSON.stringify(graph)));
    await editRichGraph(graph, 'x', undefined, opts);
    expect(sent()).not.toContain('[SCREEN]');
  });
});
