import { en, id } from '@/i18n';
import type { Outline } from '@/lib/llmTransport';
import { endBefore } from './conversationContext';
import type { ChatMessage } from './types';

// The outline shown before a large new diagram: the user accepts it, corrects it in their own words, or skips.
/** Rides on the assistant message that showed the outline: the request it answers and the list as the model gets it. */
export type OutlineState = { request: string; text: string };

const DRAW = new Set([en['outline.draw'], id['outline.draw']].map((pick) => pick.toLowerCase()));
const SKIP = new Set([en['outline.skip'], id['outline.skip']].map((pick) => pick.toLowerCase()));

/** The list sent to the model; the list shown to the user passes a translated "If no:". */
export function outlineText({ phases, decisions }: Outline, ifNo = 'If no:'): string {
  return [
    ...phases.map((phase, index) => `${index + 1}. ${phase}`),
    ...decisions.map(({ question, onNo }) => `- ${question} ${ifNo} ${onNo}`),
  ].join('\n');
}

/**
 * The request to draw when this prompt answers an outline: the latest assistant message carries `outline`. Null when
 * it does not, or for a question (the normal path takes it).
 */
export function outlineTurn(chat: ChatMessage[], prompt: string): string | null {
  const last = chat[endBefore(chat, prompt) - 1];
  const outline = last?.role === 'assistant' ? last.outline : undefined;
  if (!outline || prompt.includes('?')) return null;
  const answer = prompt.trim();
  const said = answer.toLowerCase();
  if (SKIP.has(said)) return outline.request;
  const accepted = `${outline.request}\n\n[OUTLINE]\n${outline.text}`;
  return DRAW.has(said) ? accepted : `${accepted}\n\n[CHANGES]\n${answer}`;
}
