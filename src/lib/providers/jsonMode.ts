import type { Output } from 'ai';
import { errorStatus } from '../providerErrors';
import type { ProviderAdapter, ProviderId } from './types';

// The AI SDK turns an `output` spec's responseFormat into each provider's native JSON mode
// (OpenAI response_format/text.format json_object, Gemini responseMimeType application/json).
// Output.json() would also re-parse the growing text on every delta and hold back text until it
// parses; this spec keeps the stream identical to plain text and leaves parsing to richGraphParse.
export const jsonOutput: Output.Output<string, string, never> = {
  name: 'json',
  responseFormat: Promise.resolve({ type: 'json' }),
  parseCompleteOutput: async ({ text }) => text,
  parsePartialOutput: async ({ text }) => ({ partial: text }),
  createElementStreamTransform: () => undefined,
};

// Explicit option names, plus the phrasings providers use when JSON mode is unavailable for a model
// ("JSON mode is not enabled for models/gemma-..."). The bare word "json" is deliberately not enough.
const OPTION_NAMED =
  /response_?format|response_?mime_?type|json_object|text\.format|json mode is not (enabled|supported)|json (output|response format) is not supported/i;

function namesOption(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== 'object' || depth > 3) return false;
  const e = error as { message?: unknown; responseBody?: unknown; cause?: unknown; lastError?: unknown };
  const named = [e.message, e.responseBody].some((v) => typeof v === 'string' && OPTION_NAMED.test(v));
  return named || namesOption(e.cause ?? e.lastError, depth + 1);
}

// ChatGPT plan usage names the refused field in error.param (`text.format`) under its own code.
function refusesTextOption(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== 'object' || depth > 3) return false;
  const e = error as { responseBody?: unknown; cause?: unknown; lastError?: unknown };
  const body = typeof e.responseBody === 'string' ? e.responseBody : '';
  const refused = body.includes('subscription_sharing_unsupported_capability') && /"param"\s*:\s*"text\b/.test(body);
  return refused || refusesTextOption(e.cause ?? e.lastError, depth + 1);
}

/** True when a 400/422 (or a status-less) provider error says the JSON option is rejected or unavailable. */
export function isJsonModeError(error: unknown): boolean {
  const status = errorStatus(error);
  if (status !== undefined && status !== 400 && status !== 422) return false;
  return namesOption(error) || refusesTextOption(error);
}

// Models that rejected JSON mode, as `provider:model`; later calls skip it quietly. Persisted so a
// reload does not pay the rejected request again. Not cleared on API key change: rejection is per model.
const STORAGE_KEY = 'bpmn-studio.jsonModeRejected.v1';
const MAX_REMEMBERED = 50;
let rejected: Set<string> | null = null;

function loadRejected(): Set<string> {
  if (rejected) return rejected;
  rejected = new Set();
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (Array.isArray(parsed)) {
      for (const v of parsed) if (typeof v === 'string') rejected.add(v);
    }
  } catch {
    // unreadable storage or corrupt JSON: start empty
  }
  return rejected;
}

export function rememberJsonModeRejection(provider: ProviderId, model: string): void {
  const set = loadRejected();
  set.add(`${provider}:${model}`);
  while (set.size > MAX_REMEMBERED) set.delete(set.values().next().value as string);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...set]));
  } catch {
    // storage full or blocked: the session memory still works
  }
}

export function resetJsonModeRejections(): void {
  loadRejected().clear();
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

/** Whether to ask this provider/model for native JSON mode. Gemma models on Gemini reject it. */
export function jsonModeAvailable(provider: ProviderId, mode: ProviderAdapter['jsonMode'], model: string): boolean {
  if (!mode || mode === 'none') return false;
  if (provider === 'gemini' && /^gemma-/i.test(model)) return false;
  return !loadRejected().has(`${provider}:${model}`);
}
