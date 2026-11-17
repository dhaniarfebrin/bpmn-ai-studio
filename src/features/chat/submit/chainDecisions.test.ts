import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RichGraph } from '@/lib/richGraphSchema';
import { useAppStore } from '@/store/useAppStore';
import type { ChatMessage } from '../types';
import type { ChatDecisions, SubmitContext } from './types';

vi.mock('./runModel', () => ({ changeDecisionsOutcome: vi.fn() }));
vi.mock('./applyDecisions', () => ({ applyDecisions: vi.fn() }));

import { applyDecisions } from './applyDecisions';
import { runDecisionChain, stepNames } from './chainDecisions';
import { changeDecisionsOutcome } from './runModel';

const graph: RichGraph = {
  version: 1,
  description: 'Process',
  meta: { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', originalPrompt: '', editHistory: [] },
  process: { id: 'process_1', name: 'Process', kind: 'process' },
  elements: [{ id: 'brt', type: 'bpmn:BusinessRuleTask', name: 'Credit risk' }],
  flows: [],
  target: 'c8',
};

const steps = [{ name: 'Credit risk', brtId: 'brt' }, { name: 'Fee "tier"' }];
const decisions: ChatDecisions = {
  xml: null,
  target: 'none',
  workspaceOpen: true,
  selectedIds: ['Rule_1'],
  selectedLabels: ['Row 1 · Risk'],
  names: [],
  usedBy: {},
  variables: ['age'],
  diagramName: 'Loans',
};

const decisionsOutcome = { kind: 'decisions' as const, result: {} as never, steps };
let messages: ChatMessage[];
const offer = vi.fn();
const replaceDiagram = vi.fn(async () => {});

function context(controller = new AbortController()): SubmitContext {
  return {
    modeler: {} as BpmnModeler,
    signal: controller.signal,
    studioMessageId: 'msg-test',
    model: 'm',
    onProgress: () => {},
    holdStatus: () => {},
    releaseStatus: () => {},
    requestConfirmation: async () => true,
    updateMessages: (updater) => {
      messages = updater(messages);
    },
    notify: () => {},
  };
}

const run = (ctx = context()) =>
  runDecisionChain(ctx, { prompt: 'a loan flow with decision tables', steps, history: ['User: hi'], decisions, replaceDiagram, offer });

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  messages = [];
  useAppStore.setState({ richGraph: graph });
  vi.mocked(changeDecisionsOutcome).mockResolvedValue(decisionsOutcome);
  vi.mocked(applyDecisions).mockResolvedValue({ kind: 'applied' });
});

describe('stepNames', () => {
  it('quotes each name on one line, without quote marks inside', () => {
    expect(stepNames([{ name: 'A\nb' }, { name: 'Fee "tier"' }])).toBe('"A b"; "Fee \'tier\'"');
  });
});

describe('runDecisionChain', () => {
  it('writes the named decisions for the stored diagram and links them through the stored graph', async () => {
    expect(await run()).toBe(true);
    const args = vi.mocked(changeDecisionsOutcome).mock.calls[0][1];
    expect(args.prompt).toBe('Write these decisions as decision tables: "Credit risk"; "Fee \'tier\'".\n\na loan flow with decision tables');
    expect(args).toMatchObject({ steps, history: ['User: hi'], withSelection: false });
    // The diagram was just stored with its engine; the decisions follow it, not the target read before it existed.
    expect(args.decisions).toMatchObject({ target: 'c8', variables: ['age'] });
    expect(vi.mocked(applyDecisions).mock.calls[0][1]).toMatchObject({ outcome: decisionsOutcome, baseXml: null, target: 'c8', graph, replaceDiagram });
    expect(offer).not.toHaveBeenCalled();
    expect(messages).toEqual([]);
  });

  it.each([
    ['a question back', { kind: 'clarify' as const, question: 'Which?', options: [] }],
    ['an answer instead of a change', { kind: 'answer' as const, text: 'No.' }],
  ])('keeps the diagram, says so and offers the decisions again on %s', async (_name, outcome) => {
    vi.mocked(changeDecisionsOutcome).mockResolvedValue(outcome);
    expect(await run()).toBe(false);
    expect(applyDecisions).not.toHaveBeenCalled();
    expect(messages[0].display).toContain('The process is saved.');
    expect(offer).toHaveBeenCalledWith(steps);
  });

  it('offers again when the model call fails', async () => {
    vi.mocked(changeDecisionsOutcome).mockRejectedValue(new Error('provider down'));
    expect(await run()).toBe(false);
    expect(messages).toHaveLength(1);
    expect(offer).toHaveBeenCalledWith(steps);
  });

  it.each(['declined', 'no-change', 'failed'] as const)('offers again when the decisions were not stored (%s)', async (kind) => {
    vi.mocked(applyDecisions).mockResolvedValue(kind === 'failed' ? { kind, renderError: 'x' } : { kind });
    expect(await run()).toBe(false);
    expect(offer).toHaveBeenCalledWith(steps);
  });

  it('a cancel keeps the diagram and the offer, and adds no message', async () => {
    const controller = new AbortController();
    controller.abort();
    vi.mocked(changeDecisionsOutcome).mockResolvedValue({ kind: 'cancelled' });
    expect(await run(context(controller))).toBe(false);
    expect(messages).toEqual([]);
    expect(offer).toHaveBeenCalledWith(steps);
  });
});
