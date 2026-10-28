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
export const appliedPayload = (summary: string | undefined, description: string) =>
  `Applied. ${summary ?? description}`;
export const clarifyPayload = (question: string, options: string[]) =>
  `Asked: ${question} Options: ${options.join(' | ')}`;

const flat = (text: string) => text.replace(/\s+/g, ' ').trim();
const cut = (text: string, limit = HISTORY_LINE_CHARS) =>
  text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text;

// `chat` is the conversation before this request. Newest lines fill the budget; an empty
// result lets the caller fall back to the edit-history prompts.
export function conversationLines(
  chat: ChatMessage[],
  request: string,
  { budget = HISTORY_BUDGET_CHARS, maxLines = Infinity } = {},
): string[] {
  const asked = flat(request);
  let end = chat.length;
  // A failed attempt leaves the request in the chat; the model gets it as [REQ].
  while (end > 0 && chat[end - 1].role === 'user' && flat(chat[end - 1].payload) === asked) end--;
  const lines: string[] = [];
  let used = 0;
  let latestReply = true;
  for (let i = end - 1; i >= 0 && lines.length < maxLines; i--) {
    const text = flat(chat[i].payload);
    if (!text) continue;
    const isReply = chat[i].role === 'assistant';
    const limit = isReply && latestReply ? Math.min(LATEST_REPLY_CHARS, budget - 'Assistant: '.length - 1) : HISTORY_LINE_CHARS;
    if (isReply) latestReply = false;
    const line = `${isReply ? 'Assistant' : 'User'}: ${cut(text, limit)}`;
    if (used + line.length + 1 > budget) break;
    used += line.length + 1;
    lines.unshift(line);
  }
  return lines;
}
