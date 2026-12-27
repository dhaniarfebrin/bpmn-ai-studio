import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RichGraph } from '@/lib/richGraphSchema';

vi.mock('@/lib/llmTransport', () => ({
  analyzeRichGraph: vi.fn(),
  analyzeRichGraphFromImage: vi.fn(),
  determineIntent: vi.fn(),
  editRichGraph: vi.fn(),
  explainRichGraph: vi.fn(),
  hasProcessSubject: vi.fn(async () => true),
  interviewQuestion: vi.fn(),
  outlineNewDiagram: vi.fn(),
  isConcreteRequest: vi.fn(async () => true),
  proposeGraphOps: vi.fn(),
  repairRichGraph: vi.fn(),
  routeModelRequest: vi.fn(),
}));

import {
  analyzeRichGraph,
  determineIntent,
  hasProcessSubject,
  interviewQuestion,
  isConcreteRequest,
  proposeGraphOps,
  routeModelRequest,
} from '@/lib/llmTransport';
import { runModel } from './runModel';
import type { ChatMessage } from '../types';
import type { SubmitContext } from './types';

function graph(): RichGraph {
  return {
    version: 1,
    description: 'Leave request',
    meta: { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', originalPrompt: '', editHistory: [] },
    process: { id: 'process_1', name: 'Leave', kind: 'process' },
    elements: [
      { id: 'start', type: 'bpmn:StartEvent', name: 'Employee asks' },
      { id: 'task', type: 'bpmn:UserTask', name: 'Review' },
      { id: 'end', type: 'bpmn:EndEvent', name: 'End' },
    ],
    flows: [
      { id: 'f1', from: 'start', to: 'task', kind: 'sequence' },
      { id: 'f2', from: 'task', to: 'end', kind: 'sequence' },
    ],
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

const ask = (slot: NonNullable<ChatMessage['interview']>['slot'], n: number): ChatMessage => ({ role: 'assistant', display: 'q', payload: 'q', interview: { slot, n } });
const say = (text: string): ChatMessage => ({ role: 'user', display: text, payload: text });
const worded = { question: 'Who starts it?', picks: ['Employee', 'Manager'] };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(interviewQuestion).mockResolvedValue(worded);
  vi.mocked(analyzeRichGraph).mockResolvedValue(graph());
  vi.mocked(proposeGraphOps).mockResolvedValue({
    description: 'Added a step.',
    ops: [{ kind: 'create-element', element: { id: 'task_2', type: 'bpmn:UserTask', name: 'Approve' } }],
  });
});

describe('interview start', () => {
  it('asks the topic question on an empty canvas with no model call', async () => {
    const outcome = await runModel(context(), { prompt: 'Interview me', image: null, baseGraph: null });
    // The topic question offers the same four starting points as the bare-request question.
    expect(outcome).toMatchObject({
      kind: 'clarify',
      options: ['Leave request approval', 'Purchase approval', 'Employee onboarding', 'Customer complaint handling'],
      interview: { slot: 'topic', n: 1 },
    });
    expect(interviewQuestion).not.toHaveBeenCalled();
    expect(hasProcessSubject).not.toHaveBeenCalled();
    expect(determineIntent).not.toHaveBeenCalled();
  });

  it('answers with the fixed note on a diagram with content: no model call, no edit', async () => {
    const outcome = await runModel(context(), { prompt: 'Interview me', image: null, baseGraph: graph() });
    expect(outcome).toMatchObject({ kind: 'answer' });
    expect((outcome as { text: string }).text).toContain('empty canvas');
    expect(interviewQuestion).not.toHaveBeenCalled();
    expect(proposeGraphOps).not.toHaveBeenCalled();
    expect(determineIntent).not.toHaveBeenCalled();
    expect(routeModelRequest).not.toHaveBeenCalled();
  });
});

describe('interview answers', () => {
  it('asks the same question again, with no picks, when the edit clarifies', async () => {
    vi.mocked(proposeGraphOps).mockResolvedValue({ description: '', ops: [], clarify: { question: 'Which one?', options: ['Review', 'End'] } });
    const outcome = await runModel(context(), { prompt: 'Manager approves', image: null, baseGraph: graph(), chat: [ask('next', 4)] });
    expect(outcome).toMatchObject({ kind: 'clarify', options: [], interview: { slot: 'next', n: 4 } });
    const { question } = outcome as { question: string };
    expect(question).toContain('could not place that');
    expect(question).toContain('What happens next?');
    expect(question).not.toContain('Which one?');
  });

  it('skips the interview for a prompt with a question mark and takes the router path', async () => {
    vi.mocked(routeModelRequest).mockResolvedValue({ intent: 'talk', kind: 'bpmn', decisions: [] });
    vi.mocked(determineIntent).mockResolvedValue('talk');
    await runModel(context(), { prompt: 'Why is Review needed?', image: null, baseGraph: graph(), chat: [ask('next', 4)] }).catch(() => undefined);
    expect(interviewQuestion).not.toHaveBeenCalled();
    expect(vi.mocked(proposeGraphOps).mock.calls.every((call) => !String(call[1]).startsWith('Add a step'))).toBe(true);
  });

  it('skips the bare gate, the subject check, the classifier and the vague gate', async () => {
    // "Employee" is a one-word answer: the bare/vague gates would otherwise ask what to draw or change.
    const chat = [ask('start', 2)];
    await runModel(context(), { prompt: 'Employee', image: null, baseGraph: graph(), chat });
    expect(hasProcessSubject).not.toHaveBeenCalled();
    expect(determineIntent).not.toHaveBeenCalled();
    expect(isConcreteRequest).not.toHaveBeenCalled();
    expect(routeModelRequest).not.toHaveBeenCalled();
  });

  it('answers the topic with only the next question: no draw, no edit call', async () => {
    const outcome = await runModel(context(), { prompt: 'Leave request', image: null, baseGraph: null, chat: [ask('topic', 1)] });
    expect(outcome).toMatchObject({ kind: 'clarify', interview: { slot: 'start', n: 2 }, options: ['Employee', 'Manager'] });
    expect((outcome as { question: string }).question).toContain('Who starts it?');
    expect(analyzeRichGraph).not.toHaveBeenCalled();
    expect(proposeGraphOps).not.toHaveBeenCalled();
  });

  it('draws the first diagram from the topic and the start answer, with no history', async () => {
    const chat = [ask('topic', 1), say('Leave request'), ask('start', 2)];
    const outcome = await runModel(context(), { prompt: 'Employee submits', image: null, baseGraph: null, chat });
    expect(analyzeRichGraph).toHaveBeenCalledTimes(1);
    expect(vi.mocked(analyzeRichGraph).mock.calls[0][0]).toBe('Process: Leave request. Starts when: Employee submits');
    expect(proposeGraphOps).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ kind: 'graph', interview: { kind: 'question', state: { slot: 'first', n: 3 } } });
  });

  it('adds later answers with incremental ops, as a confirmed edit, and keeps the typed text as history', async () => {
    const chat = [ask('first', 3)];
    const outcome = await runModel(context(), { prompt: 'Manager approves', image: null, baseGraph: graph(), chat });
    expect(analyzeRichGraph).not.toHaveBeenCalled();
    const call = vi.mocked(proposeGraphOps).mock.calls[0];
    expect(call[1]).toBe('Add a step "Manager approves" right after the start event, connected to it.');
    expect(call[3]).toMatchObject({ confirmedEdit: true });
    expect(outcome).toMatchObject({ kind: 'graph', interview: { kind: 'question', state: { slot: 'next', n: 4 } } });
  });

  it('appends the control pick to the picks of the next and decider questions', async () => {
    const next = await runModel(context(), { prompt: 'Manager approves', image: null, baseGraph: graph(), chat: [ask('first', 3)] });
    expect(next).toMatchObject({ interview: { options: ['Employee', 'Manager', 'No more steps'] } });
    const decider = await runModel(context(), { prompt: 'No more steps', image: null, baseGraph: graph(), chat: [ask('next', 4)] });
    expect(decider).toMatchObject({ kind: 'clarify', interview: { slot: 'decider', n: 5 } });
    expect(proposeGraphOps).toHaveBeenCalledTimes(1);
  });

  it('fails open to the fixed question with no picks when the question call fails', async () => {
    vi.mocked(interviewQuestion).mockResolvedValue(null);
    const outcome = await runModel(context(), { prompt: 'Leave request', image: null, baseGraph: null, chat: [ask('topic', 1)] });
    expect(outcome).toMatchObject({ kind: 'clarify', options: [], interview: { slot: 'start', n: 2 } });
    expect((outcome as { question: string }).question).toContain('What starts it?');
  });

  it('ends with a summary after the last slot, with the edit applied first', async () => {
    const outcome = await runModel(context(), { prompt: 'Request is closed', image: null, baseGraph: graph(), chat: [ask('end', 7)] });
    expect(outcome).toMatchObject({ kind: 'graph', interview: { kind: 'done' } });
    expect(interviewQuestion).not.toHaveBeenCalled();
  });

  it('ends at the cap', async () => {
    const outcome = await runModel(context(), { prompt: 'Another step', image: null, baseGraph: graph(), chat: [ask('next', 12)] });
    expect(outcome).toMatchObject({ kind: 'graph', interview: { kind: 'done' } });
  });

  it('answers a typed stop word with the summary and no model call', async () => {
    const outcome = await runModel(context(), { prompt: 'cukup', image: null, baseGraph: graph(), chat: [ask('next', 4)] });
    expect(outcome).toMatchObject({ kind: 'answer' });
    expect(proposeGraphOps).not.toHaveBeenCalled();
    expect(interviewQuestion).not.toHaveBeenCalled();
  });
});
