import { describe, expect, it } from 'vitest';
import type { RichGraph } from '@/lib/richGraphSchema';
import { digestOf, interviewMessage, interviewRequest, interviewSummary, interviewTurn, MAX_DIGEST_LINES, MAX_QUESTIONS, nextSlot } from './interview';
import type { ChatMessage } from './types';

const ask = (slot: NonNullable<ChatMessage['interview']>['slot'], n: number): ChatMessage => ({ role: 'assistant', display: 'q', payload: 'q', interview: { slot, n } });
const say = (text: string): ChatMessage => ({ role: 'user', display: text, payload: text });

function graph(extra: Partial<RichGraph> = {}): RichGraph {
  return {
    version: 1,
    description: 'd',
    meta: { createdAt: 'x', updatedAt: 'x', originalPrompt: '', editHistory: [] },
    process: { id: 'p', name: 'P', kind: 'process' },
    elements: [
      { id: 'end', type: 'bpmn:EndEvent', name: 'Done' },
      { id: 'task', type: 'bpmn:UserTask', name: 'Review' },
      { id: 'start', type: 'bpmn:StartEvent', name: 'Submitted' },
      { id: 'gw', type: 'bpmn:ExclusiveGateway', name: 'Approved?' },
    ],
    flows: [
      { id: 'f1', from: 'start', to: 'task', kind: 'sequence' },
      { id: 'f2', from: 'task', to: 'gw', kind: 'sequence' },
      { id: 'f3', from: 'gw', to: 'end', kind: 'sequence' },
    ],
    lanes: [{ id: 'l1', name: 'HR', order: 0 }],
    ...extra,
  };
}

describe('interviewRequest', () => {
  it.each(['Interview me', 'interview me!', 'tanya saya', 'Wawancara saya'])('starts on %s', (prompt) => {
    expect(interviewRequest(prompt)).toBe(true);
  });
  it.each(['interview me about leave requests', 'make a leave request', ''])('does not start on %s', (prompt) => {
    expect(interviewRequest(prompt)).toBe(false);
  });
});

describe('nextSlot', () => {
  it('walks topic, start, first, next, decider, no, end in order', () => {
    expect(nextSlot('topic', 'Leave', 1)).toBe('start');
    expect(nextSlot('start', 'Employee', 2)).toBe('first');
    expect(nextSlot('first', 'Fill form', 3)).toBe('next');
    expect(nextSlot('decider', 'Manager', 5)).toBe('no');
    expect(nextSlot('no', 'Rejected', 6)).toBe('end');
    expect(nextSlot('end', 'Closed', 7)).toBeNull();
  });
  it('repeats next until the control pick, in either language', () => {
    expect(nextSlot('next', 'Manager reviews', 4)).toBe('next');
    expect(nextSlot('next', 'No more steps', 5)).toBe('decider');
    expect(nextSlot('next', 'Tidak ada langkah lagi', 5)).toBe('decider');
  });
  it('skips the no slot when there is no decision', () => {
    expect(nextSlot('decider', 'No decision here', 5)).toBe('end');
    expect(nextSlot('decider', 'Tidak ada keputusan', 5)).toBe('end');
  });
  it('stops at the cap', () => {
    expect(nextSlot('next', 'Another step', MAX_QUESTIONS)).toBeNull();
    expect(nextSlot('next', 'Another step', MAX_QUESTIONS - 1)).toBe('next');
  });
});

describe('interviewTurn', () => {
  it('is null when the latest assistant message carries no interview state', () => {
    expect(interviewTurn([{ role: 'assistant', display: 'hi', payload: 'hi' }], 'Employee')).toBeNull();
    expect(interviewTurn([], 'Employee')).toBeNull();
  });
  it('treats the next prompt as the answer to the asked slot', () => {
    const turn = interviewTurn([ask('first', 3)], 'Fill the form');
    expect(turn).toEqual({
      kind: 'answer',
      slot: 'first',
      n: 3,
      request: 'Add a step "Fill the form" right after the start event, connected to it.',
    });
  });
  it('composes the first draw from the topic answer and the start answer', () => {
    const chat = [ask('topic', 1), say('Leave request'), ask('start', 2)];
    expect(interviewTurn(chat, 'Employee submits')).toMatchObject({
      slot: 'start',
      request: 'Process: Leave request. Starts when: Employee submits',
    });
  });
  it('has nothing to change for the topic and for the control picks', () => {
    expect(interviewTurn([ask('topic', 1)], 'Leave request')).toMatchObject({ request: null });
    expect(interviewTurn([ask('next', 4)], 'No more steps')).toMatchObject({ request: null });
    expect(interviewTurn([ask('decider', 5)], 'Tidak ada keputusan')).toMatchObject({ request: null });
  });
  it.each(['enough', 'Stop', 'cukup', 'Sudah.', "that's all"])('stops on %s', (word) => {
    expect(interviewTurn([ask('next', 4)], word)).toEqual({ kind: 'stop' });
  });
  it('stops on done and selesai only in the next and decider slots', () => {
    for (const word of ['done', 'Selesai']) {
      expect(interviewTurn([ask('next', 4)], word)).toEqual({ kind: 'stop' });
      expect(interviewTurn([ask('decider', 5)], word)).toEqual({ kind: 'stop' });
      expect(interviewTurn([ask('first', 3)], word)).toMatchObject({ kind: 'answer', slot: 'first' });
      expect(interviewTurn([ask('end', 7)], word)).toMatchObject({ kind: 'answer', slot: 'end' });
    }
  });
  it.each(['first', 'end', 'start'] as const)('stops on enough and cukup in the %s slot', (slot) => {
    expect(interviewTurn([ask(slot, 3)], 'enough')).toEqual({ kind: 'stop' });
    expect(interviewTurn([ask(slot, 3)], 'cukup')).toEqual({ kind: 'stop' });
  });
  it('does not take a prompt with a question mark as an answer', () => {
    expect(interviewTurn([ask('first', 3)], 'Why do you ask?')).toBeNull();
  });
  it('does not stop on a longer sentence that contains a stop word', () => {
    expect(interviewTurn([ask('next', 4)], 'stop the payment')).toMatchObject({ kind: 'answer' });
  });
  it('skips the failed attempt that is already in the chat', () => {
    expect(interviewTurn([ask('first', 3), say('Fill the form')], 'Fill the form')).toMatchObject({ slot: 'first' });
  });
  it('is over once a plain message follows the question', () => {
    expect(interviewTurn([ask('first', 3), say('x'), { role: 'assistant', display: 'ok', payload: 'ok' }], 'y')).toBeNull();
  });
});

describe('digestOf', () => {
  it('lists lanes, then start, steps, gateways and ends in flow order', () => {
    expect(digestOf(graph())).toBe('lane: HR\nstart: Submitted\nstep: Review\ngateway: Approved?\nend: Done');
  });
  it('is empty without a diagram and cut at the line cap', () => {
    expect(digestOf(null)).toBe('');
    const elements = Array.from({ length: 40 }, (_, i) => ({ id: `t${i}`, type: 'bpmn:UserTask' as const, name: `Step ${i}` }));
    expect(digestOf(graph({ elements, flows: [], lanes: [] })).split('\n')).toHaveLength(MAX_DIGEST_LINES);
  });
});

describe('messages', () => {
  it('builds a question with picks that send only the pick', () => {
    const message = interviewMessage({ kind: 'question', question: 'Next?', options: ['A', 'B'], state: { slot: 'next', n: 4 } });
    expect(message).toMatchObject({ role: 'assistant', display: 'Next?', clarify: { prompt: '', options: ['A', 'B'] }, interview: { slot: 'next', n: 4 } });
  });
  it('builds a plain question when there are no picks, and a plain summary when done', () => {
    const plain = interviewMessage({ kind: 'question', question: 'What?', options: [], state: { slot: 'start', n: 2 } });
    expect(plain).not.toHaveProperty('clarify');
    expect(plain.interview).toEqual({ slot: 'start', n: 2 });
    expect(interviewMessage({ kind: 'done', text: 'Done.' })).toEqual({ role: 'assistant', display: 'Done.', payload: 'Done.' });
  });
  it('counts the steps in the summary', () => {
    expect(interviewSummary(graph())).toContain('1');
    expect(interviewSummary(null)).not.toContain('{steps}');
  });
});
