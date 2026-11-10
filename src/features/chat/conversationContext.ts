import { flat } from '@/lib/promptText';
import { selectedSuffix } from '@/lib/selectionContext';
import type { StickyRoute } from '@/lib/routing/stickyRoute';
import type { ChatMessage } from './types';

// What the model sees of the conversation: `payload` lines, not what the user reads.
export const HISTORY_LINE_CHARS = 240;
// The latest assistant reply (often an explain answer) is what "add that" points into.
export const LATEST_REPLY_CHARS = 1200;
export const HISTORY_BUDGET_CHARS = 2000;
export const ROUTER_TAIL_MESSAGES = 2;
export const ROUTER_TAIL_CHARS = 400;

export const DECLINED_PAYLOAD = 'Not applied: the user kept the current diagram.';
export const NO_CHANGE_PAYLOAD = 'No change was needed.';
// Failed and cancelled requests leave no reply; say so, or the model may still carry them out.
export const NOT_DONE_PAYLOAD = 'Not done (failed or cancelled).';
export const appliedPayload = (summary: string | undefined, description: string) =>
  `Applied. ${summary ?? description}`;
export const clarifyPayload = (question: string, options: string[]) =>
  `Asked: ${question} Options: ${options.join(' | ')}`;

const cut = (text: string, limit = HISTORY_LINE_CHARS) =>
  text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text;

// `chat` is the conversation before this request. Newest lines fill the budget; an empty
// result lets the caller fall back to the edit-history prompts.
export function conversationLines(
  chat: ChatMessage[],
  request: string,
  { budget = HISTORY_BUDGET_CHARS, maxLines = Infinity } = {},
): string[] {
  // A failed attempt leaves the request in the chat; the model gets it as [REQ].
  const end = endBefore(chat, request);
  const lines: string[] = [];
  let used = 0;
  let latestReply = true;
  for (let i = end - 1; i >= 0 && lines.length < maxLines; i--) {
    const text = flat(chat[i].payload);
    if (!text) continue;
    const isReply = chat[i].role === 'assistant';
    const limit = isReply && latestReply ? Math.min(LATEST_REPLY_CHARS, budget - 'Assistant: '.length - 1) : HISTORY_LINE_CHARS;
    if (isReply) latestReply = false;
    const suffix = isReply ? '' : selectedSuffix(chat[i].selection);
    const line = `${isReply ? 'Assistant' : 'User'}: ${cut(text, limit)}${suffix}`;
    const unanswered = !isReply && (i + 1 === end || chat[i + 1].role === 'user');
    const block = unanswered ? [line, `Assistant: ${NOT_DONE_PAYLOAD}`] : [line];
    const size = block.reduce((sum, entry) => sum + entry.length + 1, 0);
    if (used + size > budget) break;
    used += size;
    lines.unshift(...block);
  }
  return lines;
}

// A failed attempt leaves the request in the chat; skip it, as `conversationLines` does.
export function endBefore(chat: ChatMessage[], request: string): number {
  const asked = flat(request);
  let end = chat.length;
  while (end > 0 && chat[end - 1].role === 'user' && flat(chat[end - 1].payload) === asked) end--;
  return end;
}

// The route of the assistant reply this request answers: only the immediate next user turn continues a form or decisions turn.
export function stickyRouteOf(chat: ChatMessage[], request: string): StickyRoute | undefined {
  const last = chat[endBefore(chat, request) - 1];
  return last?.role === 'assistant' ? last.route : undefined;
}

// Marks the assistant messages an update added, so they carry the route of the turn.
export function stampRoute(prev: ChatMessage[], next: ChatMessage[], route: StickyRoute | undefined): ChatMessage[] {
  if (!route) return next;
  return next.map((message, index) => (index >= prev.length && message.role === 'assistant' && !message.route ? { ...message, route } : message));
}
