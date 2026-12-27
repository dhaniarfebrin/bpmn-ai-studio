import { getStoragePort } from '@/lib/storagePort';
import { isTabStale, scopedKey } from '@/lib/workspace';
import { INTERVIEW_SLOTS, MAX_QUESTIONS } from './interview';
import { MAX_FINDINGS, type Finding } from './submit/findings';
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

// A malformed clarify is dropped; the message itself still loads.
function withValidClarify(message: ChatMessage): ChatMessage {
  if (message.clarify === undefined) return message;
  const { prompt, options } = (message.clarify ?? {}) as Record<string, unknown>;
  const valid =
    typeof prompt === 'string' &&
    Array.isArray(options) &&
    options.length > 0 &&
    options.every((option) => typeof option === 'string');
  if (valid) return message;
  return { role: message.role, display: message.display, payload: message.payload };
}

function validInterview(value: unknown): value is NonNullable<ChatMessage['interview']> {
  if (typeof value !== 'object' || value === null) return false;
  const { slot, n } = value as Record<string, unknown>;
  return (
    typeof slot === 'string' &&
    (INTERVIEW_SLOTS as readonly string[]).includes(slot) &&
    typeof n === 'number' &&
    Number.isInteger(n) &&
    n >= 1 &&
    n <= MAX_QUESTIONS
  );
}

function validOutline(value: unknown): value is NonNullable<ChatMessage['outline']> {
  if (typeof value !== 'object' || value === null) return false;
  const { request, text } = value as Record<string, unknown>;
  return typeof request === 'string' && request !== '' && typeof text === 'string' && text !== '';
}

function validFinding(value: unknown): value is Finding {
  if (typeof value !== 'object' || value === null) return false;
  const { elementId, name, problem, fix } = value as Record<string, unknown>;
  return (
    typeof problem === 'string' &&
    typeof fix === 'string' &&
    fix !== '' &&
    (elementId === undefined || typeof elementId === 'string') &&
    (name === undefined || typeof name === 'string')
  );
}

const CHANGE_KINDS = ['added', 'removed', 'updated', 'renamed', 'other'];

// Malformed extras are dropped; the message itself still loads.
function withValidExtras(message: ChatMessage): ChatMessage {
  const { changes, cancelled, selection, openDecision, openForm, openFormReview, openReqdoc, route, suggestions, findings, interview, outline, ...rest } = message;
  const validFindings = Array.isArray(findings) ? findings.filter(validFinding).slice(0, MAX_FINDINGS) : [];
  const validChanges =
    Array.isArray(changes) &&
    changes.length > 0 &&
    changes.every(
      (item) =>
        typeof item === 'object' &&
        item !== null &&
        CHANGE_KINDS.includes(item.kind) &&
        typeof item.text === 'string',
    );
  return {
    ...rest,
    ...(validChanges && { changes }),
    ...(message.role === 'assistant' && validFindings.length > 0 && { findings: validFindings }),
    ...(cancelled === true && message.role === 'user' && { cancelled }),
    ...(message.role === 'assistant' && typeof openDecision === 'string' && openDecision !== '' && { openDecision }),
    ...(message.role === 'assistant' && (openReqdoc === 'prd' || openReqdoc === 'srs') && { openReqdoc }),
    ...(message.role === 'assistant' && (route === 'form' || route === 'dmn') && { route }),
    ...(message.role === 'assistant' && validInterview(interview) && { interview }),
    ...(message.role === 'assistant' && validOutline(outline) && { outline }),
    ...(message.role === 'assistant' && typeof openForm === 'string' && openForm !== '' && {
      openForm,
      ...(openFormReview === true && { openFormReview }),
    }),
    ...(message.role === 'assistant' &&
      Array.isArray(suggestions) &&
      suggestions.length > 0 &&
      suggestions.every((item) => typeof item === 'string') && { suggestions: suggestions.slice(0, 3) }),
    ...(message.role === 'user' &&
      Array.isArray(selection) &&
      selection.length > 0 &&
      selection.every((label) => typeof label === 'string') && { selection }),
  };
}

export function loadChatMessages(): ChatMessage[] {
  const port = getStoragePort();
  if (!port) return [];
  try {
    const raw = port.get(scopedKey(CHAT_STORAGE_KEY));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isChatMessage).slice(-MAX_CHAT_MESSAGES).map(withValidClarify).map(withValidExtras);
  } catch {
    return [];
  }
}

export function saveChatMessages(messages: ChatMessage[]): void {
  const port = getStoragePort();
  if (!port || isTabStale()) return;
  try {
    port.set(scopedKey(CHAT_STORAGE_KEY), JSON.stringify(messages.slice(-MAX_CHAT_MESSAGES)));
  } catch {
    // Storage full or blocked; the chat still works without persistence.
  }
}
