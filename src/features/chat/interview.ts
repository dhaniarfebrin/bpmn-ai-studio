import { en, id, t } from '@/i18n';
import type { RichGraph } from '@/lib/richGraphSchema';
import { flat } from '@/lib/promptText';
import { clarifyPayload, endBefore } from './conversationContext';
import type { ChatMessage } from './types';

// Interview mode: code owns the order, the cap and the stop; the model only words each question.
// Order: topic, start, first, next (repeats), decider, no, end.
export const INTERVIEW_SLOTS = ['topic', 'start', 'first', 'next', 'decider', 'no', 'end'] as const;
export type InterviewSlot = (typeof INTERVIEW_SLOTS)[number];
/** Rides on the assistant message that asked the question: which slot it asked and how many questions are asked so far. */
export type InterviewState = { slot: InterviewSlot; n: number };
/** What follows an applied answer: the next question, or the closing summary. */
export type InterviewNext = { kind: 'question'; question: string; options: string[]; state: InterviewState } | { kind: 'done'; text: string };
export type InterviewTurn = { kind: 'answer'; slot: InterviewSlot; n: number; request: string | null } | { kind: 'stop' };

export const MAX_QUESTIONS = 12;
export const MAX_DIGEST_LINES = 30;

const normalize = (text: string) =>
  text
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const START_PHRASES = new Set([normalize(en['interview.start']), normalize(id['interview.start']), 'tanya saya', 'interview me']);
// Stops in every slot.
const STOP_PHRASES = new Set([
  'enough', 'stop', 'thats all', 'that is all', 'that is enough', 'im done', 'stop interview', 'cukup', 'sudah cukup', 'udah cukup', 'berhenti',
]);
// Also real step names ("Done", "Selesai"): a stop only where "no more" is what they mean.
const SOFT_STOP_PHRASES = new Set(['done', 'finish', 'finished', 'selesai', 'sudah', 'udah', 'sudah selesai', 'udah selesai']);
const NO_MORE = new Set([normalize(en['interview.pickNoMore']), normalize(id['interview.pickNoMore'])]);
const NO_DECISION = new Set([normalize(en['interview.pickNoDecision']), normalize(id['interview.pickNoDecision'])]);

/** The prompt asks to be interviewed ("interview me", "tanya saya", "wawancara saya"). */
export const interviewRequest = (prompt: string): boolean => START_PHRASES.has(normalize(prompt));
const isStop = (prompt: string, slot: InterviewSlot) => {
  const said = normalize(prompt);
  return STOP_PHRASES.has(said) || ((slot === 'next' || slot === 'decider') && SOFT_STOP_PHRASES.has(said));
};

/** The slot that follows `slot` once `answer` is given, or null when the interview is over (last slot or the cap). */
export function nextSlot(slot: InterviewSlot, answer: string, n: number): InterviewSlot | null {
  if (n >= MAX_QUESTIONS) return null;
  const said = normalize(answer);
  switch (slot) {
    case 'topic':
      return 'start';
    case 'start':
      return 'first';
    case 'first':
      return 'next';
    case 'next':
      return NO_MORE.has(said) ? 'decider' : 'next';
    case 'decider':
      return NO_DECISION.has(said) ? 'end' : 'no';
    case 'no':
      return 'end';
    case 'end':
      return null;
  }
}

/** The control pick code appends to a question: it skips ahead, so the user is never stuck repeating a slot. */
export function controlPick(slot: InterviewSlot): string | null {
  if (slot === 'next') return t('interview.pickNoMore');
  if (slot === 'decider') return t('interview.pickNoDecision');
  return null;
}

// The user's answer to the topic question: the user message right after the assistant message that asked it.
function topicOf(chat: ChatMessage[], end: number): string {
  for (let i = end - 1; i >= 0; i--) {
    if (chat[i].role === 'assistant' && chat[i].interview?.slot === 'topic') {
      const reply = chat[i + 1];
      return reply?.role === 'user' ? flat(reply.payload) : '';
    }
  }
  return '';
}

// The request the edit gets for one answer; the wrapper is English, the answer stays as typed.
function composeRequest(slot: InterviewSlot, answer: string, topic: string): string | null {
  const said = normalize(answer);
  switch (slot) {
    case 'topic':
      return null;
    case 'start':
      return `${topic ? `Process: ${topic}. ` : ''}Starts when: ${answer}`;
    case 'first':
      return `Add a step "${answer}" right after the start event, connected to it.`;
    case 'next':
      return NO_MORE.has(said)
        ? null
        : `Add a step "${answer}" after the latest step of the main flow and before the end event, connected in sequence.`;
    case 'decider':
      return NO_DECISION.has(said)
        ? null
        : `After the latest step add a decision made by "${answer}": an exclusive gateway with an approve path that continues the main flow and a reject path.`;
    case 'no':
      return `On the reject path of the decision: ${answer}. Add that as the step or end event of the rejected path.`;
    case 'end':
      return `The process ends when: ${answer}. Name the end event of the main path accordingly.`;
  }
}

/**
 * Whether this prompt answers an interview question: the latest assistant message carries `interview`. A stop word
 * ends it; otherwise `request` is what the edit gets (null: nothing to change, such as the topic or a control pick).
 */
export function interviewTurn(chat: ChatMessage[], prompt: string): InterviewTurn | null {
  const end = endBefore(chat, prompt);
  const last = chat[end - 1];
  const state = last?.role === 'assistant' ? last.interview : undefined;
  if (!state) return null;
  // A question is not an answer: the normal path takes it and the interview ends.
  if (prompt.includes('?')) return null;
  if (isStop(prompt, state.slot)) return { kind: 'stop' };
  const answer = prompt.trim();
  return { kind: 'answer', slot: state.slot, n: state.n, request: composeRequest(state.slot, answer, topicOf(chat, end)) };
}

const isGateway = (type: string) => type.endsWith('Gateway');

/** Lane, start, step, gateway and end names in flow order, one per line, at most MAX_DIGEST_LINES. Empty for no diagram. */
export function digestOf(graph: RichGraph | null): string {
  if (!graph) return '';
  const lines = (graph.lanes ?? []).map((lane) => `lane: ${lane.name.trim() || '(unnamed)'}`);
  const ordered: RichGraph['elements'] = [];
  const seen = new Set<string>();
  const visit = (from: string) => {
    const queue = [from];
    while (queue.length > 0) {
      const id = queue.shift() as string;
      if (seen.has(id)) continue;
      const element = graph.elements.find((item) => item.id === id);
      if (!element) continue;
      seen.add(id);
      ordered.push(element);
      for (const flow of graph.flows) if (flow.kind === 'sequence' && flow.from === id) queue.push(flow.to);
    }
  };
  for (const start of graph.elements.filter((element) => element.type === 'bpmn:StartEvent')) visit(start.id);
  for (const element of graph.elements) if (!seen.has(element.id) && !element.type.includes('Boundary')) ordered.push(element);
  for (const element of ordered) {
    const kind = element.type === 'bpmn:StartEvent' ? 'start' : element.type === 'bpmn:EndEvent' ? 'end' : isGateway(element.type) ? 'gateway' : 'step';
    lines.push(`${kind}: ${element.name.trim() || '(unnamed)'}`);
  }
  return lines.slice(0, MAX_DIGEST_LINES).join('\n');
}

/** The closing line of a finished interview: code-built, no model call. */
export function interviewSummary(graph: RichGraph | null): string {
  const steps = (graph?.elements ?? []).filter((element) => /Task$|SubProcess$|CallActivity$/.test(element.type)).length;
  return steps > 0 ? t('interview.summary', { steps }) : t('interview.stopped');
}

/** The assistant message that carries the next question, or the closing summary. */
export function interviewMessage(next: InterviewNext): ChatMessage {
  if (next.kind === 'done') return { role: 'assistant', display: next.text, payload: next.text };
  const { question, options, state } = next;
  return {
    role: 'assistant',
    display: question,
    payload: options.length > 0 ? clarifyPayload(question, options) : question,
    ...(options.length > 0 && { clarify: { prompt: '', options } }),
    interview: state,
  };
}
