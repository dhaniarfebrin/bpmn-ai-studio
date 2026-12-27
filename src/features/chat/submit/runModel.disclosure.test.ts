import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RichGraph } from '@/lib/richGraphSchema';
import { clearDiagnostics, getDiagnostics } from '@/lib/diagnostics';

vi.mock('@/lib/llmTransport', () => ({
  analyzeRichGraph: vi.fn(),
  analyzeRichGraphFromImage: vi.fn(),
  determineIntent: vi.fn(),
  editRichGraph: vi.fn(),
  explainRichGraph: vi.fn(),
  hasProcessSubject: vi.fn(async () => true),
  isConcreteRequest: vi.fn(async () => true),
  outlineNewDiagram: vi.fn(),
  proposeGraphOps: vi.fn(),
  repairRichGraph: vi.fn(),
}));

import {
  analyzeRichGraph,
  determineIntent,
  explainRichGraph,
  proposeGraphOps,
} from '@/lib/llmTransport';
import { runModel } from './runModel';
import type { SubmitContext } from './types';

function graph(overrides: Partial<RichGraph> = {}): RichGraph {
  return {
    version: 1,
    description: 'Review process',
    meta: { createdAt: 'x', updatedAt: 'x', originalPrompt: '', editHistory: [] },
    process: { id: 'process_1', name: 'Process', kind: 'process' },
    elements: [
      { id: 'start', type: 'bpmn:StartEvent', name: 'Start' },
      { id: 'task_review', type: 'bpmn:UserTask', name: 'Review' },
      { id: 'end', type: 'bpmn:EndEvent', name: 'End' },
    ],
    flows: [
      { id: 'flow_1', from: 'start', to: 'task_review', kind: 'sequence' },
      { id: 'flow_2', from: 'task_review', to: 'end', kind: 'sequence' },
    ],
    ...overrides,
  };
}

function context(): SubmitContext {
  return {
    modeler: {} as BpmnModeler,
    signal: new AbortController().signal,
    studioMessageId: 'msg-test',
    model: 'test-model',
    onProgress: () => {},
    holdStatus: () => {},
    releaseStatus: () => {},
    requestConfirmation: async () => true,
    updateMessages: () => {},
    notify: () => {},
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  clearDiagnostics();
});

describe('runModel disclosure filter', () => {
  it('scrubs an answer and records a diagnostic', async () => {
    vi.mocked(determineIntent).mockResolvedValue('talk');
    vi.mocked(explainRichGraph).mockResolvedValue('Itu tidak ada di RichGraph ini; `bpmn:BusinessRuleTask` ada.');
    const outcome = await runModel(context(), { prompt: 'apakah support DMN?', image: null, baseGraph: graph() });
    expect(outcome).toEqual({ kind: 'answer', text: 'Itu tidak ada di diagram ini; Business Rule Task ada.' });
    expect(getDiagnostics().some((entry) => entry.message === 'Internal term filtered')).toBe(true);
  });

  it('scrubs the description of a generated diagram', async () => {
    vi.mocked(analyzeRichGraph).mockResolvedValue(graph({ description: 'Built from the RichGraph schema.' }));
    const outcome = await runModel(context(), { prompt: 'buat proses review', image: null, baseGraph: null });
    expect(outcome.kind).toBe('graph');
    expect(outcome.kind === 'graph' && outcome.graph.description).toBe('Built from the diagram.');
  });

  it('scrubs clarify question and options', async () => {
    vi.mocked(proposeGraphOps).mockResolvedValue({
      clarify: { question: 'Which laneId?', options: ['Sales', 'attachedTo Finance'] },
    });
    const outcome = await runModel(context(), { prompt: 'rename the lane', image: null, baseGraph: graph() });
    expect(outcome).toEqual({
      kind: 'clarify',
      question: 'Which lane?',
      options: ['Sales', 'attached element Finance'],
    });
  });

  it('does not touch a term the user named an element with', async () => {
    vi.mocked(determineIntent).mockResolvedValue('talk');
    vi.mocked(explainRichGraph).mockResolvedValue('The lane laneId owns the review.');
    const base = graph({ lanes: [{ id: 'l1', name: 'laneId', order: 0 }] });
    const outcome = await runModel(context(), { prompt: 'who owns the review?', image: null, baseGraph: base });
    expect(outcome).toEqual({ kind: 'answer', text: 'The lane laneId owns the review.' });
    expect(getDiagnostics()).toEqual([]);
  });

  it('does not touch a term inside a flow label or a note', async () => {
    vi.mocked(determineIntent).mockResolvedValue('talk');
    vi.mocked(explainRichGraph).mockResolvedValue('The branch "Pay (REQUEST)" leads on; the note says see [STATE].');
    const base = graph();
    base.flows[0] = { ...base.flows[0], label: 'Pay (REQUEST)' };
    base.elements.push({ id: 'n1', type: 'bpmn:TextAnnotation', name: 'Note', text: 'see [STATE]' });
    const outcome = await runModel(context(), { prompt: 'what happens?', image: null, baseGraph: base });
    expect(outcome).toEqual({ kind: 'answer', text: 'The branch "Pay (REQUEST)" leads on; the note says see [STATE].' });
  });
});
