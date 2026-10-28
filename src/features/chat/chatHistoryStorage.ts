import { isTabStale, scopedKey } from '@/lib/workspace';
import type { ChatMessage } from './types';

export const CHAT_STORAGE_KEY = 'bpmn-studio.chat.v1';
export const MAX_CHAT_MESSAGES = 50;

function isChatMessage(value: unknown): value is ChatMessage {
  if (typeof value !== 'object' || value === null) return false;
  const { role, display, payload } = value as Record<string, unknown>;
  return (
    (role === 'user' || role === 'assistant') &&
    typeof display === 'string' &&
    typeof payload === 'string'
  );
}

export function loadChatMessages(): ChatMessage[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(scopedKey(CHAT_STORAGE_KEY));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isChatMessage).slice(-MAX_CHAT_MESSAGES);
  } catch {
    return [];
  }
}

export function saveChatMessages(messages: ChatMessage[]): void {
  if (typeof localStorage === 'undefined' || isTabStale()) return;
  try {
    localStorage.setItem(scopedKey(CHAT_STORAGE_KEY), JSON.stringify(messages.slice(-MAX_CHAT_MESSAGES)));
  } catch {
    // Storage full or blocked; the chat still works without persistence.
  }
}
